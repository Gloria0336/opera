import {
  FormEvent,
  startTransition,
  useDeferredValue,
  useEffect,
  useState
} from "react";
import YAML from "yaml";

import { api, streamUrl } from "./api";
import type {
  BundleResponse,
  CampaignSummary,
  StepResponse,
  StreamEnvelope,
  ViewResponse
} from "./types";

const createPayload = {
  name: "絲絨海岸劇本",
  description: "用來測試多代理 TRPG 編排流程的高壓力劇本。",
  player_name: "艾莉．佛斯",
  premise: "一名使節離奇失蹤、被雨水吞沒的市集，以及太多急著搶下第一個真相的勢力。"
};

const keyLabels: Record<string, string> = {
  campaign: "劇本",
  rulebook: "規則書",
  world_entries: "世界設定條目",
  latest_snapshot: "最新快照",
  timeline: "時間線",
  memories: "記憶",
  director_notes: "導演備註",
  gm_briefs: "GM 簡報",
  resolutions: "解析結果",
  name: "名稱",
  description: "描述",
  status: "狀態",
  player_actor_id: "玩家角色 ID",
  active_run_id: "目前執行序 ID",
  metadata_json: "中繼資料",
  id: "ID",
  title: "標題",
  body: "內容",
  category: "分類",
  visibility_scope: "可見範圍",
  tags_json: "標籤",
  role: "角色類型",
  persona: "人物設定",
  motives_json: "動機",
  secret_motives: "秘密動機",
  model_provider: "模型供應商",
  model_name: "模型名稱",
  temperature: "溫度",
  current_scene: "目前場景",
  active_objectives_json: "進行中目標",
  npc_statuses_json: "NPC 狀態",
  raw_state_json: "原始狀態",
  run_id: "執行序 ID",
  sequence_no: "序號",
  event_kind: "事件類型",
  source_channel: "來源頻道",
  actor_id: "角色 ID",
  payload_json: "附加資料",
  created_at: "建立時間",
  scope: "範圍",
  artifact_type: "記憶類型",
  summary: "摘要",
  facts_json: "事實",
  recent_excerpt: "近期摘錄",
  source_event_ids_json: "來源事件 ID",
  token_count: "Token 數",
  note_type: "備註類型",
  is_consumed: "已消耗",
  reveal_in_context: "顯示於上下文",
  seed: "種子",
  rule_version: "規則版本",
  outcome: "結果",
  total: "總值",
  target: "目標值",
  breakdown_json: "拆解資訊",
  override_source: "覆寫來源",
  narration: "敘述",
  audience: "視角",
  layers: "層級",
  current_node: "目前節點",
  gm_output: "GM 輸出",
  actor_turns: "角色回合",
  resolution: "解析",
  node_log: "節點紀錄",
  interrupt_payload: "中斷資料",
  event: "事件",
  timestamp: "時間戳記",
  public_text: "公開文字",
  hidden_intent: "隱藏意圖",
  scene_title: "場景標題",
  pressure: "壓力",
  detail: "細節",
  node: "節點"
};

const valueLabels: Record<string, string> = {
  active: "進行中",
  paused: "已暫停",
  interrupted: "已中斷",
  idle: "待命中",
  completed: "已完成",
  public: "公開",
  private: "私密",
  world: "世界",
  player: "玩家",
  gm: "GM",
  director: "導演",
  agent: "代理",
  npc: "NPC",
  system: "系統",
  load_state: "載入狀態",
  director_preface: "導演前置階段",
  gm_frame: "GM 場景鋪陳",
  actor_round: "角色反應回合",
  rules_resolution: "規則解析",
  state_commit: "狀態提交",
  summarize: "摘要整理",
  awaiting_next_step: "等待下一步",
  campaign_created: "劇本建立",
  player_action: "玩家行動",
  actor_turn: "角色回合",
  nudge: "提示",
  inject_event: "注入事件",
  note: "備註",
  public_summary: "公開摘要",
  compressed_summary: "壓縮摘要",
  success: "成功",
  failure: "失敗",
  critical_success: "大成功",
  critical_failure: "大失敗",
  investigate: "調查",
  watchful: "警戒",
  guarded: "戒備",
  skittish: "驚惶",
  created: "已建立",
  pause_before_node: "節點前暫停",
  manual_step_complete: "手動步驟完成"
};

function translateText(value: string): string {
  return valueLabels[value] ?? value;
}

function localizeData(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(localizeData);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, innerValue]) => [keyLabels[key] ?? key, localizeData(innerValue)])
    );
  }
  if (typeof value === "string") {
    return translateText(value);
  }
  return value;
}

function prettyLocalized(value: unknown): string {
  return JSON.stringify(localizeData(value), null, 2);
}

export default function App() {
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>("");
  const [bundle, setBundle] = useState<BundleResponse | null>(null);
  const [directorView, setDirectorView] = useState<ViewResponse | null>(null);
  const [gmView, setGMView] = useState<ViewResponse | null>(null);
  const [playerView, setPlayerView] = useState<ViewResponse | null>(null);
  const [stepResult, setStepResult] = useState<StepResponse | null>(null);
  const [exportFormat, setExportFormat] = useState("json");
  const [exportedContent, setExportedContent] = useState("");
  const [importBuffer, setImportBuffer] = useState("");
  const [logMessages, setLogMessages] = useState<StreamEnvelope[]>([]);
  const [playerAction, setPlayerAction] = useState("我檢查使節最後走過的路線，並詢問附近的目擊者。");
  const [directorNote, setDirectorNote] = useState("讓薇菈在下一幕帶著誘人的提議登場。");
  const [gmBrief, setGMBrief] = useState("強化政治張力，並讓玩家面臨艱難取捨。");
  const [injectedEvent, setInjectedEvent] = useState("碼頭上空掠過一道脈衝工藝引發的閃焰。");
  const [status, setStatus] = useState("待命中。");
  const deferredLogs = useDeferredValue(logMessages);

  const playerActor = bundle?.actors.find((actor) => actor.role === "player") ?? null;

  async function loadCampaigns() {
    const data = await api.listCampaigns();
    setCampaigns(data);
    if (!selectedCampaignId && data[0]) {
      setSelectedCampaignId(data[0].id);
    }
  }

  async function refreshCampaignState(campaignId: string) {
    const [bundleResponse, director, gm] = await Promise.all([
      api.getCampaign(campaignId),
      api.getDirectorView(campaignId),
      api.getGMView(campaignId)
    ]);
    setBundle(bundleResponse);
    setDirectorView(director);
    setGMView(gm);
    if (bundleResponse.campaign.player_actor_id) {
      const player = await api.getAgentView(
        campaignId,
        bundleResponse.campaign.player_actor_id
      );
      setPlayerView(player);
    }
  }

  useEffect(() => {
    void loadCampaigns();
  }, []);

  useEffect(() => {
    if (!selectedCampaignId) {
      return;
    }
    startTransition(() => {
      void refreshCampaignState(selectedCampaignId);
    });
  }, [selectedCampaignId]);

  useEffect(() => {
    if (!selectedCampaignId) {
      return;
    }
    const source = new EventSource(streamUrl(selectedCampaignId));
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data) as StreamEnvelope;
      setLogMessages((current) => [payload, ...current].slice(0, 30));
    };
    return () => source.close();
  }, [selectedCampaignId]);

  async function handleCreateCampaign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("正在建立劇本...");
    const created = await api.createCampaign(createPayload);
    setBundle(created);
    setSelectedCampaignId(created.campaign.id);
    setStatus(`已建立劇本：${created.campaign.name}。`);
    await loadCampaigns();
  }

  async function handleRunStep() {
    if (!selectedCampaignId) return;
    setStatus("正在執行一個編排步驟...");
    const result = await api.stepCampaign(selectedCampaignId, {
      run_id: bundle?.campaign.active_run_id ?? null,
      max_actor_turns: 3
    });
    setStepResult(result);
    setStatus(`步驟已完成，目前節點為 ${translateText(result.current_node)}。`);
    await refreshCampaignState(selectedCampaignId);
  }

  async function handlePlayerAction() {
    if (!selectedCampaignId || !playerActor) return;
    await api.postPlayerAction(selectedCampaignId, {
      actor_id: playerActor.id,
      content: playerAction,
      intent: "調查"
    });
    setStatus("玩家行動已加入佇列。");
    await refreshCampaignState(selectedCampaignId);
  }

  async function handleDirectorNote() {
    if (!selectedCampaignId) return;
    await api.postDirectorAction(selectedCampaignId, {
      title: "導演提示",
      content: directorNote,
      command_type: "nudge",
      payload: { share_with_gm: true }
    });
    setStatus("導演備註已加入佇列。");
    await refreshCampaignState(selectedCampaignId);
  }

  async function handleGMBrief() {
    if (!selectedCampaignId) return;
    await api.postGMBrief(selectedCampaignId, {
      title: "GM 簡報",
      body: gmBrief,
      reveal_in_context: true,
      payload: { tone: "緊張" }
    });
    setStatus("GM 簡報已儲存。");
    await refreshCampaignState(selectedCampaignId);
  }

  async function handleInjectedEvent() {
    if (!selectedCampaignId) return;
    await api.postInjectedEvent(selectedCampaignId, {
      title: "強制事件",
      body: injectedEvent,
      payload: { spotlight: "碼頭" }
    });
    setStatus("注入事件已加入佇列。");
    await refreshCampaignState(selectedCampaignId);
  }

  async function handleExport() {
    if (!selectedCampaignId) return;
    const exported = await api.exportCampaign(selectedCampaignId, exportFormat);
    setExportedContent(exported.content);
    setStatus(`劇本已匯出為 ${exportFormat.toUpperCase()} 格式。`);
  }

  async function handleImport() {
    if (!selectedCampaignId || !importBuffer.trim()) return;
    const parsed = importBuffer.trim().startsWith("{")
      ? JSON.parse(importBuffer)
      : YAML.parse(importBuffer);
    await api.importCampaign(selectedCampaignId, {
      payload: parsed,
      preserve_ids: false
    });
    setStatus("劇本已匯入目前工作區。");
    await loadCampaigns();
  }

  const latestScene = bundle?.latest_snapshot?.current_scene ?? "尚未選擇劇本。";
  const recentTimeline = bundle?.timeline.slice(-8).reverse() ?? [];

  return (
    <div className="app-shell">
      <header className="hero">
        <div>
          <p className="eyebrow">本機優先多代理 TRPG</p>
          <h1>Opera 控制台</h1>
          <p className="hero-copy">
            建立劇本、塑造隱藏的導演層、檢視隔離記憶，並讓整個角色群一步一步推進劇情。
          </p>
        </div>
        <div className="hero-card">
          <span>狀態</span>
          <strong>{status}</strong>
          <p>{latestScene}</p>
        </div>
      </header>

      <main className="dashboard">
        <section className="panel campaign-panel">
          <div className="panel-heading">
            <h2>劇本總覽</h2>
            <select
              value={selectedCampaignId}
              onChange={(event) => setSelectedCampaignId(event.target.value)}
            >
              <option value="">請選擇劇本</option>
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </select>
          </div>

          <form onSubmit={handleCreateCampaign} className="stack">
            <button type="submit">建立示範劇本</button>
          </form>

          {bundle && (
            <div className="stack">
              <div className="stat-grid">
                <div>
                  <span>執行序</span>
                  <strong>{bundle.campaign.active_run_id ?? "目前沒有執行中的流程"}</strong>
                </div>
                <div>
                  <span>角色</span>
                  <strong>{bundle.actors.length}</strong>
                </div>
                <div>
                  <span>記憶</span>
                  <strong>{bundle.memories.length}</strong>
                </div>
              </div>
              <p>{bundle.campaign.description}</p>
              <button type="button" onClick={handleRunStep}>
                執行一步
              </button>
            </div>
          )}
        </section>

        <section className="panel editor-panel">
          <div className="panel-heading">
            <h2>世界觀 / 規則 / NPC 編輯器</h2>
            <span>混合模式</span>
          </div>
          <div className="split">
            <article>
              <h3>規則書</h3>
              <pre>{prettyLocalized(bundle?.rulebook ?? {})}</pre>
            </article>
            <article>
              <h3>世界設定條目</h3>
              <pre>{prettyLocalized(bundle?.world_entries ?? [])}</pre>
            </article>
          </div>
          <div className="stack">
            <div className="inline-controls">
              <select value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}>
                <option value="json">JSON</option>
                <option value="yaml">YAML</option>
                <option value="markdown">Markdown</option>
              </select>
              <button type="button" onClick={handleExport}>
                匯出
              </button>
            </div>
            <textarea
              value={exportedContent}
              onChange={(event) => setExportedContent(event.target.value)}
              placeholder="匯出內容會顯示在這裡。"
            />
            <textarea
              value={importBuffer}
              onChange={(event) => setImportBuffer(event.target.value)}
              placeholder="將 JSON 或 YAML 的匯出資料貼在這裡，即可匯入劇本副本。"
            />
            <button type="button" onClick={handleImport}>
              匯入資料
            </button>
          </div>
        </section>

        <section className="panel execution-panel">
          <div className="panel-heading">
            <h2>執行檢視</h2>
            <span>{translateText(stepResult?.current_node ?? "idle")}</span>
          </div>
          <div className="stack">
            <label>
              玩家行動
              <textarea value={playerAction} onChange={(event) => setPlayerAction(event.target.value)} />
            </label>
            <button type="button" onClick={handlePlayerAction}>
              送出玩家行動
            </button>
            <pre>{prettyLocalized(stepResult?.node_log ?? [])}</pre>
            <pre>{prettyLocalized(stepResult?.gm_output ?? {})}</pre>
            <pre>{prettyLocalized(stepResult?.resolution ?? {})}</pre>
          </div>
        </section>

        <section className="panel memory-panel">
          <div className="panel-heading">
            <h2>記憶 / 狀態檢視</h2>
            <span>L1-L4</span>
          </div>
          <div className="split">
            <article>
              <h3>導演視角</h3>
              <pre>{prettyLocalized(directorView?.layers ?? {})}</pre>
            </article>
            <article>
              <h3>GM 視角</h3>
              <pre>{prettyLocalized(gmView?.layers ?? {})}</pre>
            </article>
          </div>
          <article>
            <h3>玩家視角</h3>
            <pre>{prettyLocalized(playerView?.layers ?? {})}</pre>
          </article>
        </section>

        <section className="panel director-panel">
          <div className="panel-heading">
            <h2>導演控制台</h2>
            <span>隱藏頻道</span>
          </div>
          <div className="stack">
            <label>
              給 GM 的隱藏提示
              <textarea value={gmBrief} onChange={(event) => setGMBrief(event.target.value)} />
            </label>
            <button type="button" onClick={handleGMBrief}>
              傳送 GM 簡報
            </button>
            <label>
              導演備註
              <textarea value={directorNote} onChange={(event) => setDirectorNote(event.target.value)} />
            </label>
            <button type="button" onClick={handleDirectorNote}>
              送出導演備註
            </button>
            <label>
              強制注入事件
              <textarea value={injectedEvent} onChange={(event) => setInjectedEvent(event.target.value)} />
            </label>
            <button type="button" onClick={handleInjectedEvent}>
              注入事件
            </button>
          </div>
        </section>

        <section className="panel timeline-panel">
          <div className="panel-heading">
            <h2>時間線 / 串流</h2>
            <span>最近 {recentTimeline.length} 筆事件</span>
          </div>
          <div className="timeline">
            {recentTimeline.map((event) => (
              <article key={event.id}>
                <header>
                  <strong>{event.title}</strong>
                  <span>
                    {translateText(event.source_channel)} #{event.sequence_no}
                  </span>
                </header>
                <p>{event.body}</p>
              </article>
            ))}
          </div>
          <div className="stream-log">
            {deferredLogs.map((message, index) => (
              <pre key={`${message.timestamp}-${index}`}>{prettyLocalized(message)}</pre>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
