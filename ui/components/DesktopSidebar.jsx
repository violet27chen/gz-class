import React, { useState } from "react";
import { formatCountdown, lessonEndTime, lessonStartTime } from "../clock.mjs";
import { Icon } from "./Primitives.jsx";
import { MiniMonthCalendar } from "./ScheduleViews.jsx";
import { ThemeEmblem } from "./ThemeDecor.jsx";

export function DesktopSidebar({
  palette, activePalette, student, snap, calendar, activeViewWeek, week, now, selectedDay,
  onPickDate, focusLesson, liveLesson, activeBreak, nextInfo, onOpenDetail, onOpenMap,
  aiOpen, onToggleAi, share, isSharedMode, onOpenShare, notifyEnabled, onOpenNotify,
  onOpenAddCustom, onOpenCompare, hasLessons, onOpenStats, onOpenPoster, onExportIcs,
  onOpenTheme, cxLoggedIn, onOpenCx, avatarIdentity, avatarUrl, userInitial, onPickAvatar, displayUser,
  netDotClass, netShortText, onOpenAccount
}) {
  const [focusExpanded, setFocusExpanded] = useState(false);

  return (
    <aside className="sidebar" aria-label="侧边导航">
      <div className="sb-brand">
        <div className="sb-brand-copy">
          <div className="sb-brand-head">
            <strong>广职课表</strong>
            {palette !== "apple" && (
              <span className="sb-theme-badge" title={`当前主题：${activePalette.name}`}>
                <ThemeEmblem palette={palette} size={13} />
              </span>
            )}
          </div>
          <span>{student?.ClassName || snap?.Term || "广西职业技术大学"}</span>
        </div>
      </div>

      <MiniMonthCalendar
        monday={calendar.Monday}
        activeWeek={activeViewWeek}
        currentWeek={week}
        nowDate={now.date}
        selectedDay={selectedDay}
        onPickDate={onPickDate}
        collapsible
        defaultExpanded={false}
      />

      {focusLesson && (
        <div className={"sb-focus" + (liveLesson ? " is-live" : "") + (focusExpanded ? "" : " is-collapsed")}>
          <button
            type="button"
            className="sbf-head is-toggle"
            aria-expanded={focusExpanded}
            onClick={() => setFocusExpanded((v) => !v)}
          >
            <span className="sbf-kicker">
              <i />
              {liveLesson ? "正在上课" : (activeBreak ? `${activeBreak.kind === "lunch" ? "午休中" : "休息中"} · 下节课` : "即将开始")}
            </span>
            <span className="sbf-head-right">
              {!liveLesson && nextInfo && <span className="sbf-count">{formatCountdown(nextInfo.minutesUntil)}</span>}
              <Icon name="chevron" size={12} className={"sb-fold-chev" + (focusExpanded ? " is-open" : "")} />
            </span>
          </button>
          {focusExpanded && (
            <>
              <button type="button" className="sbf-body" onClick={() => onOpenDetail(focusLesson)}>
                <strong>{focusLesson.Name}</strong>
                <div className="sbf-meta">
                  <span>{liveLesson ? `${lessonStartTime(liveLesson, calendar)}–${lessonEndTime(liveLesson, calendar)}` : `${nextInfo.dayLabel} ${nextInfo.start}`}</span>
                  {focusLesson.Room && <span>· {focusLesson.Room}</span>}
                </div>
              </button>
              {focusLesson.Room && (
                <button type="button" className="sbf-nav-btn" onClick={() => onOpenMap(focusLesson.Room)}>
                  <Icon name="nav" size={12} /><span>地图导航</span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      <nav className="sb-nav" aria-label="常用工具">
        <div className="sb-sec-title">工具</div>
        <button type="button" id="ai-btn" className={"sb-item ai-entry" + (aiOpen ? " active" : "")} onClick={onToggleAi}>
          <Icon name="sparkle" size={15} />
          <span>AI 课表助手</span>
          <em className="sb-tag">Agent</em>
        </button>
        <button type="button" id="map-btn" className="sb-item" onClick={() => onOpenMap("")}>
          <Icon name="map" size={15} /><span>校园地图与导航</span>
        </button>
        <button type="button" id="share-btn" className={"sb-item" + ((share.publishEnabled || isSharedMode) ? " active-accent" : "")} onClick={onOpenShare}>
          <Icon name="share" size={15} />
          <span>公网共享课表</span>
          {(share.publishEnabled || isSharedMode) && <i className="sb-dot" />}
        </button>
        <button type="button" id="notify-btn" className="sb-item" onClick={onOpenNotify}>
          <Icon name="bell" size={15} />
          <span>提醒与偏好</span>
          {notifyEnabled && <em className="sb-tag">开</em>}
        </button>
        <button type="button" id="add-custom-btn" className="sb-item" onClick={onOpenAddCustom}>
          <Icon name="plus" size={15} /><span>添加课程 / 考试</span>
        </button>
        <button type="button" className="sb-item" onClick={onOpenCompare}>
          <Icon name="users" size={15} /><span>多人空课雷达</span>
        </button>
        <button type="button" className={"sb-item" + (cxLoggedIn ? " active-accent" : "")} onClick={onOpenCx}>
          <Icon name="book" size={15} />
          <span>学习通</span>
          {cxLoggedIn && <i className="sb-dot" />}
        </button>
        {hasLessons && (
          <button type="button" className="sb-item" onClick={onOpenStats}>
            <Icon name="chart" size={15} /><span>考试与课时统计</span>
          </button>
        )}
        {hasLessons && (
          <button type="button" className="sb-item" onClick={onOpenPoster}>
            <Icon name="image" size={15} /><span>导出图片 / PDF</span>
          </button>
        )}
        {hasLessons && (
          <button type="button" className="sb-item" onClick={onExportIcs}>
            <Icon name="download" size={15} /><span>导出 .ics 日历</span>
          </button>
        )}
        <button type="button" id="theme-btn" className="sb-item" onClick={onOpenTheme}>
          <Icon name="palette" size={15} />
          <span>主题与图标</span>
          <em className="sb-tag">{activePalette.name}</em>
        </button>
      </nav>

      <div className="sb-foot">
        <div className="sb-account-row">
          <button type="button" className="sb-avatar editable" title={avatarIdentity ? "点击更换个人头像（已开启云端同步）" : "点击更换个人头像"} onClick={onPickAvatar}>
            {avatarUrl ? <img src={avatarUrl} alt="个人头像" /> : (userInitial || <Icon name={isSharedMode ? "share" : "user"} size={14} />)}
            <span className="avatar-edit-mask"><Icon name="camera" size={11} /></span>
          </button>
          <button type="button" id="account-btn" className="sb-account-info" onClick={onOpenAccount}>
            <div className="sb-acc-meta">
              <strong>{displayUser}</strong>
              <span className="sb-net-line"><i className={"net-dot " + netDotClass} />{netShortText}</span>
            </div>
          </button>
        </div>
      </div>
    </aside>
  );
}
