import React, { useState } from "react";
import { Dialog, Icon, Spinner } from "./Primitives.jsx";
import {
  AI_PROVIDER_PRESETS,
  DEFAULT_AI_CONFIG,
  saveAiConfig,
  testCustomAiConfig
} from "../utils/aiConfig.mjs";

export function AiConfigDialog({ config, onSave, onNotify, close }) {
  const [draft, setDraft] = useState(() => ({ ...DEFAULT_AI_CONFIG, ...(config || {}) }));
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const activePreset = AI_PROVIDER_PRESETS.find((p) => p.id === draft.presetId) || AI_PROVIDER_PRESETS[0];

  const pickPreset = (preset) => {
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      presetId: preset.id,
      baseUrl: preset.id === "custom" ? prev.baseUrl : preset.baseUrl,
      model: preset.id === "custom" ? prev.model : preset.defaultModel
    }));
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const r = await testCustomAiConfig(draft);
      setTestResult({ ok: true, text: `连接成功 · ${r.ms}ms` });
    } catch (err) {
      setTestResult({ ok: false, text: err?.message || "连接失败" });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (draft.mode === "custom") {
      if (!draft.baseUrl.trim() || !draft.apiKey.trim() || !draft.model.trim()) {
        onNotify?.("warn", "自定义模式请填写完整的 API 地址、API Key 和模型名称。");
        return;
      }
    }
    const saved = saveAiConfig(draft);
    onSave?.(saved);
    onNotify?.("ok", saved.mode === "official" ? "已切换为官网托管配置。" : `已切换为直连模型：${saved.model}`);
    close();
  };

  return (
    <Dialog title="AI 模型配置" close={close} className="ai-cfg-dialog">
      <form className="ai-cfg-form" onSubmit={handleSubmit}>
        <div className="seg-control full" role="tablist" aria-label="AI 接入方式">
          <button
            type="button"
            role="tab"
            aria-selected={draft.mode === "official"}
            className={draft.mode === "official" ? "active" : ""}
            onClick={() => { setTestResult(null); setDraft((d) => ({ ...d, mode: "official" })); }}
          >
            官网配置（默认）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={draft.mode === "custom"}
            className={draft.mode === "custom" ? "active" : ""}
            onClick={() => { setTestResult(null); setDraft((d) => ({ ...d, mode: "custom" })); }}
          >
            自定义直连
          </button>
        </div>

        {draft.mode === "official" ? (
          <div className="ai-cfg-official-card">
            <div className="ai-cfg-off-head">
              <Icon name="sparkle" size={16} />
              <strong>广职课表官网托管 AI</strong>
              <span className="ai-cfg-badge">免配置</span>
            </div>
          </div>
        ) : (
          <>
            <div className="ai-cfg-sec">
              <span className="ai-cfg-label">模型预设</span>
              <div className="ai-cfg-presets" role="radiogroup" aria-label="模型服务商预设">
                {AI_PROVIDER_PRESETS.map((p) => {
                  const active = draft.presetId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={"ai-cfg-preset" + (active ? " active" : "")}
                      onClick={() => pickPreset(p)}
                    >
                      <strong>{p.name}</strong>
                      <em>{p.tag}</em>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="field">
              <span>API 地址</span>
              <input
                type="text"
                value={draft.baseUrl}
                onChange={(e) => setDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                spellCheck={false}
              />
            </label>

            <label className="field">
              <span>API Key</span>
              <div className="ai-cfg-key-row">
                <input
                  type={showKey ? "text" : "password"}
                  value={draft.apiKey}
                  onChange={(e) => setDraft((d) => ({ ...d, apiKey: e.target.value }))}
                  autoComplete="off"
                  spellCheck={false}
                />
                <button
                  type="button"
                  className="btn-ghost sm"
                  onClick={() => setShowKey((v) => !v)}
                >
                  {showKey ? "隐藏" : "显示"}
                </button>
              </div>
            </label>

            <label className="field">
              <span>模型名称</span>
              <input
                type="text"
                value={draft.model}
                onChange={(e) => setDraft((d) => ({ ...d, model: e.target.value }))}
                spellCheck={false}
              />
            </label>

            {activePreset.models.length > 0 && (
              <div className="ai-cfg-models">
                {activePreset.models.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={"ai-cfg-model-chip" + (draft.model === m ? " active" : "")}
                    onClick={() => setDraft((d) => ({ ...d, model: m }))}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}

            {testResult && (
              <div className={"ai-cfg-test " + (testResult.ok ? "ok" : "err")}>
                <Icon name={testResult.ok ? "check" : "alert"} size={13} />
                <span>{testResult.text}</span>
              </div>
            )}
          </>
        )}

        <footer>
          {draft.mode === "custom" && (
            <button
              type="button"
              className="btn-ghost"
              style={{ marginRight: "auto" }}
              disabled={testing}
              onClick={handleTest}
            >
              {testing ? <><Spinner size={13} />测试中…</> : "测试连接"}
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={close}>取消</button>
          <button type="submit" className="btn-primary">保存配置</button>
        </footer>
      </form>
    </Dialog>
  );
}
