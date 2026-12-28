import React, { useState } from "react";
import { Dialog, Icon } from "./Primitives.jsx";

let rowSeq = 0;

function makeRow(term = {}) {
  return {
    uid: ++rowSeq,
    xnm: String(term.xnm || ""),
    xqm: String(term.xqm || ""),
    name: String(term.name || ""),
    yearLabel: String(term.yearLabel || ""),
    termLabel: String(term.termLabel || ""),
    startDate: String(term.startDate || "").slice(0, 10),
    endDate: String(term.endDate || "").slice(0, 10)
  };
}

function rowKey(row) {
  return row.xnm && row.xqm ? `${row.xnm}|${row.xqm}` : "";
}

function rowTitle(row) {
  const name = row.name.trim();
  if (name) return name;
  return [row.yearLabel || row.xnm, row.termLabel || row.xqm].filter(Boolean).join(" · ") || "新学期";
}

export function TermDialog({ model, api, close, onNotify }) {
  const tc = model.termConfig || {};
  const years = Array.isArray(tc.years) ? tc.years : [];
  const termOptions = Array.isArray(tc.termOptions) ? tc.termOptions : [];
  const [mode, setMode] = useState(tc.mode === "manual" ? "manual" : "auto");
  const [manualKey, setManualKey] = useState(String(tc.manualKey || ""));
  const [list, setList] = useState(() => (Array.isArray(tc.list) ? tc.list.map(makeRow) : []));
  const [error, setError] = useState("");

  const patchRow = (uid, patch) => setList(prev => prev.map(row => row.uid === uid ? { ...row, ...patch } : row));

  const addRow = () => {
    const y = years[0];
    const t = termOptions[0];
    setList(prev => [...prev, makeRow({
      xnm: y?.value || "",
      xqm: t?.value || "",
      yearLabel: y?.label || "",
      termLabel: t?.label || ""
    })]);
  };

  const removeRow = (uid) => setList(prev => prev.filter(row => row.uid !== uid));

  const validate = (rows) => {
    if (rows.some(row => !row.xnm.trim() || !row.xqm.trim())) {
      return "请补全每个学期的学年与学期代码，或删除空白行。";
    }
    if (rows.some(row => row.startDate && row.endDate && row.endDate < row.startDate)) {
      return "学期结束日期不能早于开始日期。";
    }
    return "";
  };

  const apply = (overrides = {}) => {
    if (typeof api.updateTermConfig !== "function") {
      setError("当前版本暂不支持切换学期。");
      return false;
    }
    const nextMode = overrides.mode ?? mode;
    const nextManualKey = overrides.manualKey ?? manualKey;
    const nextList = overrides.list ?? list;
    const payload = {
      mode: nextMode,
      manualKey: nextManualKey,
      list: nextList.map(row => ({
        xnm: row.xnm.trim(),
        xqm: row.xqm.trim(),
        name: row.name.trim(),
        yearLabel: row.yearLabel.trim(),
        termLabel: row.termLabel.trim(),
        startDate: row.startDate,
        endDate: row.endDate
      }))
    };
    const message = validate(payload.list);
    if (message) {
      setError(message);
      return false;
    }
    if (nextMode === "manual" && !nextManualKey) {
      setError("请先点击某个学期的「设为当前」，或将方式切换为「自动按学期时间」。");
      return false;
    }
    setError("");
    setMode(nextMode);
    setManualKey(nextManualKey);
    api.updateTermConfig(payload);
    onNotify?.("ok", "已保存并应用学期设置。");
    return true;
  };

  const saveAndClose = () => {
    if (apply()) close?.();
  };

  const useTerm = (row) => {
    const key = rowKey(row);
    if (!key) {
      setError("请先选择该学期的学年与学期。");
      return;
    }
    apply({ mode: "manual", manualKey: key });
  };

  const nowYear = new Date().getFullYear();
  const sampleYear = new Date().getMonth() + 1 >= 9 ? nowYear : nowYear - 1;
  const activeKey = String(tc.activeKey || "");
  const sourceText = tc.activeSource === "manual"
    ? "手动固定"
    : tc.activeSource === "auto"
      ? "按校历日期匹配"
      : tc.activeSource === "time"
        ? "按当前时间判断"
        : tc.activeSource === "hold"
          ? "沿用上一学期"
          : tc.activeSource === "portal"
            ? "教务当前学期"
            : tc.activeSource === "nearest" ? "按最接近的学期" : "";
  const currentText = activeKey
    ? `${tc.activeName || activeKey}${sourceText ? ` · ${sourceText}` : ""}`
    : "教务默认学期";

  return (
    <Dialog title="学期切换与校历" close={close} className="term-dialog">
      <div className="term-box">
        <div className="term-mode-row">
          <div className="seg-control full" role="tablist" aria-label="学期选择方式">
            <button type="button" role="tab" aria-selected={mode === "auto"} className={mode === "auto" ? "active" : ""} onClick={() => setMode("auto")}>自动按学期时间</button>
            <button type="button" role="tab" aria-selected={mode === "manual"} className={mode === "manual" ? "active" : ""} onClick={() => setMode("manual")}>手动固定学期</button>
          </div>
        </div>
        <p className="term-hint">
          {mode === "auto"
            ? "自动匹配顺序：已配置/同步到的学期起止日期（学期之间与假期延续到下一学期开学）→ 按今天日期推断（8 月至次年 2 月第一学期，3 月至 7 月第二学期）→ 若推断出的新学期课表还没发布且教务也没切过去，会沿用上一学期，不会把课表清空。"
            : "固定显示「设为当前」的学期，适合教务默认学期不对或下一学期尚未排课的情况。"}
        </p>
        <div className="term-current">
          <span>当前生效</span>
          <strong>{currentText}</strong>
          {tc.today && <em>今天 {tc.today}</em>}
        </div>

        <div className="term-list">
          {list.map(row => {
            const key = rowKey(row);
            const isActive = Boolean(key) && key === activeKey;
            const hasYearOption = years.some(o => o.value === row.xnm);
            const hasTermOption = termOptions.some(o => o.value === row.xqm);
            return (
              <div key={row.uid} className={"term-card" + (isActive ? " active" : "")}>
                <div className="term-card-head">
                  <div className="term-card-title">
                    <strong>{rowTitle(row)}</strong>
                    {isActive && <span className="term-badge">{tc.activeSource === "manual" ? "当前学期" : "已生效"}</span>}
                  </div>
                  <div className="term-card-actions">
                    <button type="button" className="btn-ghost sm" disabled={!key} onClick={() => useTerm(row)}>设为当前</button>
                    <button type="button" className="term-del" aria-label="删除该学期" title="删除该学期" onClick={() => removeRow(row.uid)}>
                      <Icon name="trash" size={14}/>
                    </button>
                  </div>
                </div>
                <div className="term-grid">
                  <label className="term-field">
                    <span>学年</span>
                    {years.length ? (
                      <select value={row.xnm} onChange={e => {
                        const value = e.target.value;
                        const opt = years.find(o => o.value === value);
                        patchRow(row.uid, { xnm: value, yearLabel: opt?.label || "" });
                      }}>
                        {!row.xnm && <option value="">请选择</option>}
                        {row.xnm && !hasYearOption && <option value={row.xnm}>{row.xnm}</option>}
                        {years.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : (
                      <input type="text" value={row.xnm} placeholder={`如 ${sampleYear}`} inputMode="numeric" onChange={e => patchRow(row.uid, { xnm: e.target.value, yearLabel: "" })}/>
                    )}
                  </label>
                  <label className="term-field">
                    <span>学期</span>
                    {termOptions.length ? (
                      <select value={row.xqm} onChange={e => {
                        const value = e.target.value;
                        const opt = termOptions.find(o => o.value === value);
                        patchRow(row.uid, { xqm: value, termLabel: opt?.label || "" });
                      }}>
                        {!row.xqm && <option value="">请选择</option>}
                        {row.xqm && !hasTermOption && <option value={row.xqm}>{row.xqm}</option>}
                        {termOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : (
                      <input type="text" value={row.xqm} placeholder="如 1" inputMode="numeric" onChange={e => patchRow(row.uid, { xqm: e.target.value, termLabel: "" })}/>
                    )}
                  </label>
                  <label className="term-field term-span-2">
                    <span>显示名称（可选）</span>
                    <input type="text" value={row.name} placeholder={`例如：${sampleYear}-${sampleYear + 1} 学年 第一学期`} onChange={e => patchRow(row.uid, { name: e.target.value })}/>
                  </label>
                  <label className="term-field">
                    <span>开始日期（第 1 周）</span>
                    <input type="date" value={row.startDate} onChange={e => {
                      const startDate = e.target.value;
                      const patch = { startDate };
                      if (startDate && row.endDate && row.endDate < startDate) patch.endDate = "";
                      patchRow(row.uid, patch);
                    }}/>
                  </label>
                  <label className="term-field">
                    <span>结束日期（可选）</span>
                    <input type="date" value={row.endDate} onChange={e => patchRow(row.uid, { endDate: e.target.value })}/>
                  </label>
                </div>
              </div>
            );
          })}
          {!list.length && (
            <div className="term-empty">
              <Icon name="calendar" size={20}/>
              <span>还没有配置学期。点击下方「添加学期」，然后在教务同步一次即可自动学习可选的学年与学期。</span>
            </div>
          )}
        </div>

        <button type="button" className="btn-ghost sm term-add-btn" onClick={addRow}>
          <Icon name="plus" size={13}/>添加学期
        </button>
        <p className="term-tip">开始日期会按当周对齐到周一，并作为第 1 周推算周次；结束日期留空时默认按 20 个教学周计算。未填写日期时按当前时间自动判断学期。切换学期后会优先显示该学期本地缓存，并立即从教务拉取最新课表。</p>
        {error && <p className="term-error" role="alert">{error}</p>}

        <footer>
          <button type="button" className="btn-ghost" onClick={close}>关闭</button>
          <button type="button" className="btn-primary" onClick={saveAndClose}>保存并关闭</button>
        </footer>
      </div>
    </Dialog>
  );
}
