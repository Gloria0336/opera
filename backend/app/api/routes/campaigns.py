from __future__ import annotations

import asyncio
import json

from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.db import get_db
from backend.app.engine.context_policy import (
    assemble_actor_view,
    assemble_director_view,
    assemble_gm_view,
)
from backend.app.models import Campaign
from backend.app.schemas import (
    CampaignBundleResponse,
    CampaignRead,
    CampaignViewResponse,
    CreateCampaignRequest,
    DirectorCommandRequest,
    DirectorNoteRead,
    ExportResponse,
    GMBriefRead,
    GMBriefRequest,
    ImportRequest,
    InjectEventRequest,
    PlayerActionRequest,
    StepRequest,
    StepResponse,
    StoryEventRead,
    TurnResolutionRead,
)
from backend.app.services import campaigns
from backend.app.services.events import broker
from backend.app.services.orchestrator import OrchestratorService
from backend.app.services.serialization import export_campaign, import_campaign


router = APIRouter()
orchestrator = OrchestratorService()


@router.get("", response_model=list[CampaignRead])
def list_campaigns(db: Session = Depends(get_db)) -> list[Campaign]:
    return list(db.scalars(select(Campaign).order_by(Campaign.created_at.desc())))


@router.post("", response_model=CampaignBundleResponse)
def create_campaign(payload: CreateCampaignRequest, db: Session = Depends(get_db)) -> CampaignBundleResponse:
    campaign = campaigns.create_campaign(db, payload)
    return campaigns.get_campaign_bundle_response(db, campaign.id)


@router.get("/{campaign_id}", response_model=CampaignBundleResponse)
def get_campaign(campaign_id: str, db: Session = Depends(get_db)) -> CampaignBundleResponse:
    return campaigns.get_campaign_bundle_response(db, campaign_id)


@router.post("/{campaign_id}/actions/player")
def create_player_action(
    campaign_id: str,
    payload: PlayerActionRequest,
    db: Session = Depends(get_db),
) -> dict:
    event = campaigns.record_player_action(db, campaign_id, payload)
    broker.publish(campaign_id, "player_action", {"id": event.id, "body": event.body})
    return {"event_id": event.id, "sequence_no": event.sequence_no}


@router.post("/{campaign_id}/actions/director")
def create_director_action(
    campaign_id: str,
    payload: DirectorCommandRequest,
    db: Session = Depends(get_db),
) -> dict:
    note = campaigns.record_director_note(db, campaign_id, payload)
    broker.publish(campaign_id, "director_note", {"id": note.id, "title": note.title})
    return {"note_id": note.id}


@router.post("/{campaign_id}/director/gm-brief")
def create_gm_brief(
    campaign_id: str,
    payload: GMBriefRequest,
    db: Session = Depends(get_db),
) -> dict:
    brief = campaigns.record_gm_brief(db, campaign_id, payload)
    return {"brief_id": brief.id}


@router.post("/{campaign_id}/director/inject-event")
def inject_event(
    campaign_id: str,
    payload: InjectEventRequest,
    db: Session = Depends(get_db),
) -> dict:
    note = campaigns.record_injected_event(db, campaign_id, payload)
    broker.publish(campaign_id, "inject_event", {"id": note.id, "title": note.title})
    return {"note_id": note.id}


@router.post("/{campaign_id}/run/step", response_model=StepResponse)
def run_step(
    campaign_id: str,
    payload: StepRequest,
    db: Session = Depends(get_db),
) -> dict:
    result = orchestrator.run_step(db, campaign_id, payload)
    broker.publish(campaign_id, "step_complete", result)
    return result


@router.get("/{campaign_id}/views/gm", response_model=CampaignViewResponse)
def get_gm_view(campaign_id: str, db: Session = Depends(get_db)) -> CampaignViewResponse:
    bundle = campaigns.get_campaign_components(db, campaign_id)
    return CampaignViewResponse(campaign_id=campaign_id, audience="gm", layers=assemble_gm_view(bundle))


@router.get("/{campaign_id}/views/director", response_model=CampaignViewResponse)
def get_director_view(campaign_id: str, db: Session = Depends(get_db)) -> CampaignViewResponse:
    bundle = campaigns.get_campaign_components(db, campaign_id)
    return CampaignViewResponse(campaign_id=campaign_id, audience="director", layers=assemble_director_view(bundle))


@router.get("/{campaign_id}/views/agent/{actor_id}", response_model=CampaignViewResponse)
def get_actor_view(campaign_id: str, actor_id: str, db: Session = Depends(get_db)) -> CampaignViewResponse:
    bundle = campaigns.get_campaign_components(db, campaign_id)
    actor = next(actor for actor in bundle["actors"] if actor.id == actor_id)
    return CampaignViewResponse(
        campaign_id=campaign_id,
        audience="agent",
        actor_id=actor_id,
        layers=assemble_actor_view(bundle, actor=actor, retrieval_limit=4),
    )


@router.get("/{campaign_id}/timeline")
def get_timeline(campaign_id: str, db: Session = Depends(get_db)) -> dict:
    bundle = campaigns.get_campaign_components(db, campaign_id)
    return {
        "timeline": [StoryEventRead.model_validate(item).model_dump(mode="json") for item in bundle["timeline"]],
        "director_notes": [DirectorNoteRead.model_validate(item).model_dump(mode="json") for item in bundle["director_notes"]],
        "gm_briefs": [GMBriefRead.model_validate(item).model_dump(mode="json") for item in bundle["gm_briefs"]],
        "resolutions": [TurnResolutionRead.model_validate(item).model_dump(mode="json") for item in bundle["resolutions"]],
    }


@router.post("/{campaign_id}/import", response_model=CampaignBundleResponse)
def import_into_workspace(
    campaign_id: str,
    payload: ImportRequest,
    db: Session = Depends(get_db),
) -> CampaignBundleResponse:
    imported = import_campaign(db, payload.payload, payload.preserve_ids)
    return campaigns.get_campaign_bundle_response(db, imported.id)


@router.get("/{campaign_id}/export", response_model=ExportResponse)
def export_from_workspace(
    campaign_id: str,
    format_name: str = Query(default="json", alias="format"),
    db: Session = Depends(get_db),
) -> ExportResponse:
    content, payload = export_campaign(db, campaign_id, format_name)
    return ExportResponse(format=format_name, content=content, payload=payload)


@router.get("/{campaign_id}/stream")
async def stream_campaign(campaign_id: str) -> StreamingResponse:
    queue = broker.subscribe(campaign_id)

    async def event_generator():
        try:
            yield ": connected\n\n"
            while True:
                message = await queue.get()
                yield f"data: {json.dumps(message, ensure_ascii=False)}\n\n"
        except asyncio.CancelledError:
            return
        finally:
            broker.unsubscribe(campaign_id, queue)

    return StreamingResponse(event_generator(), media_type="text/event-stream")
