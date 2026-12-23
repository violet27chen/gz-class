import React from "react";
import { Icon } from "./Primitives.jsx";

export function MobileMeView({
  avatarUrl, userInitial, isSharedMode, displayUser, student, snap, netShortText,
  avatarIdentity, share, notifyEnabled, themeSummary, hasLessons, hasCredentials,
  updated, onPickAvatar, onClearAvatar, onOpenAccount, onOpenShare, onOpenNotify,
  onOpenTheme, onOpenTerm, termSummary, onOpenCompare, cxLoggedIn, onOpenCx, onOpenStats, onOpenPoster, onCheckIntranet,
  onExportIcs, onCheckUpdate, onOpenAbout, onClearTimetable, onLogout
}) {
  return (
    <div className="ios-settings">
      <div className="ios-profile">
        <button type="button" className="sb-avatar lg editable" title="点击更换个人头像" onClick={onPickAvatar}>
          {avatarUrl ? <img src={avatarUrl} alt="个人头像" /> : (userInitial || <Icon name={isSharedMode ? "share" : "user"} size={18} />)}
          <span className="avatar-edit-mask"><Icon name="camera" size={14} /></span>
        </button>
        <button type="button" className="ios-prof-main" onClick={onOpenAccount}>
          <div className="ios-prof-copy">
            <strong>{displayUser}</strong>
            <span>{[student?.ClassName || snap?.Term || "点击登录教务账号", netShortText].filter(Boolean).join(" · ")}</span>
          </div>
          <Icon name="right" size={15} />
        </button>
      </div>

      <div className="pref-group">
        <button type="button" className="pref-action" onClick={onPickAvatar}>
          <span><Icon name="camera" size={16} />更换个人头像</span>
          <em>{avatarIdentity ? "云端同步" : "仅本地生效"}<Icon name="right" size={14} /></em>
        </button>
        {avatarUrl && (
          <button type="button" className="pref-action" onClick={onClearAvatar}>
            <span><Icon name="user" size={16} />恢复默认文字头像</span>
            <Icon name="right" size={14} />
          </button>
        )}
      </div>

      <div className="pref-group">
        <button type="button" className="pref-action" onClick={onOpenNotify}>
          <span><Icon name="bell" size={16} />提醒与通知监听</span>
          <em>{notifyEnabled ? "已开启" : "已关闭"}<Icon name="right" size={14} /></em>
        </button>
        {onOpenTerm && (
          <button type="button" className="pref-action" onClick={onOpenTerm}>
            <span><Icon name="calendar" size={16} />学期切换与校历</span>
            <em>{termSummary}<Icon name="right" size={14} /></em>
          </button>
        )}
        <button type="button" className="pref-action" onClick={onOpenTheme}>
          <span><Icon name="palette" size={16} />主题、布局与图标</span>
          <em>{themeSummary}<Icon name="right" size={14} /></em>
        </button>
        <button type="button" className="pref-action" onClick={onOpenCompare}>
          <span><Icon name="users" size={16} />多人空课雷达</span>
          <Icon name="right" size={14} />
        </button>
        <button type="button" className="pref-action" onClick={onOpenCx}>
          <span><Icon name="book" size={16} />学习通</span>
          <em>{cxLoggedIn ? "已登录" : "未登录"}<Icon name="right" size={14} /></em>
        </button>
        {hasLessons && (
          <button type="button" className="pref-action" onClick={onOpenStats}>
            <span><Icon name="chart" size={16} />考试与课时统计</span>
            <Icon name="right" size={14} />
          </button>
        )}
        {hasLessons && (
          <button type="button" className="pref-action" onClick={onOpenPoster}>
            <span><Icon name="image" size={16} />导出图片 / A4 PDF</span>
            <Icon name="right" size={14} />
          </button>
        )}
      </div>

      <div className="pref-group">
        <button type="button" className="pref-action" onClick={onCheckIntranet}>
          <span><Icon name="wifi" size={16} />检测校园内网</span>
          <em>{netShortText}<Icon name="right" size={14} /></em>
        </button>
        {hasLessons && (
          <button type="button" className="pref-action" onClick={onExportIcs}>
            <span><Icon name="download" size={16} />导出 .ics 日历</span>
            <Icon name="right" size={14} />
          </button>
        )}
        <button type="button" className="pref-action" onClick={onCheckUpdate}>
          <span><Icon name="sync" size={16} />检查软件更新</span>
          <Icon name="right" size={14} />
        </button>
        <button type="button" className="pref-action" onClick={onOpenAbout}>
          <span><Icon name="shield" size={16} />关于与隐私协议</span>
          <Icon name="right" size={14} />
        </button>
      </div>

      {(hasLessons || hasCredentials || isSharedMode) && (
        <div className="pref-group">
          {hasLessons && (
            <button type="button" className="pref-action danger" onClick={onClearTimetable}>
              <span><Icon name="trash" size={16} />清空本地课表</span>
            </button>
          )}
          {(hasCredentials || isSharedMode) && (
            <button type="button" className="pref-action danger" onClick={onLogout}>
              <span><Icon name="logout" size={16} />退出登录</span>
            </button>
          )}
        </div>
      )}

      {updated && <p className="ios-foot-note">上次同步：{updated}</p>}
    </div>
  );
}
