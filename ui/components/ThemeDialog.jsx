import React, { useRef, useState } from "react";
import {
  BG_MOTIONS, CARD_MOTIONS, CARD_STYLES, DEFAULT_LAYOUT, DEFAULT_WALLPAPER, FONT_SCALES, GRID_LINES,
  LAYOUT_PRESETS, RADIUS_MODES, TEXT_ALIGNS, THEME_PALETTES, WEEKEND_MODES,
  compressImageFile
} from "../utils/platform.mjs";
import { Dialog, Icon } from "./Primitives.jsx";
import { ThemeEmblem } from "./ThemeDecor.jsx";
import { deleteVideoMedia, isVideoFile, saveVideoMedia, useResolvedMedia } from "../utils/mediaStore.mjs";
import { APP_ICON_PRESETS, DEFAULT_APP_ICON, cropAppIconFile, renderPresetIconPng } from "../utils/appIcons.mjs";

export function PresetIconSvg({ preset, size = 48 }) {
  const p = preset || APP_ICON_PRESETS[0];
  const gid = `icg-${p.id}-${size}`;
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" style={{ display: "block", flex: "none" }}>
      <defs>
        <linearGradient id={gid} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={p.c1}/>
          <stop offset="52%" stopColor={p.c2}/>
          <stop offset="100%" stopColor={p.c3}/>
        </linearGradient>
      </defs>
      <rect x="18" y="18" width="476" height="476" rx="114" fill={`url(#${gid})`}/>
      <rect x="21" y="21" width="470" height="470" rx="111" fill="none" stroke="rgba(255,255,255,0.34)" strokeWidth="6"/>
      <rect x="96" y="108" width="320" height="296" rx="56" fill="rgba(255,255,255,0.28)" stroke="rgba(255,255,255,0.58)" strokeWidth="5"/>
      <rect x="166" y="84" width="30" height="54" rx="15" fill="rgba(255,255,255,0.92)"/>
      <rect x="316" y="84" width="30" height="54" rx="15" fill="rgba(255,255,255,0.92)"/>
      <line x1="126" y1="184" x2="386" y2="184" stroke="rgba(255,255,255,0.38)" strokeWidth="5" strokeLinecap="round"/>
      <rect x="132" y="212" width="114" height="68" rx="22" fill={p.pill}/>
      <rect x="266" y="212" width="114" height="68" rx="22" fill="rgba(255,255,255,0.38)"/>
      <rect x="132" y="298" width="166" height="64" rx="22" fill="rgba(255,255,255,0.48)"/>
      <circle cx="348" cy="330" r="28" fill={p.dot} stroke="rgba(255,255,255,0.9)" strokeWidth="6"/>
    </svg>
  );
}

function LayoutWireframe({ id }) {
  if (id === "topbar") {
    return (
      <div className="lw-box lw-topbar" aria-hidden="true">
        <span className="lw-top-strip"/>
        <div className="lw-grid">
          <span className="lw-c c1"/><span className="lw-c c2"/><span className="lw-c c3"/>
          <span className="lw-c c4"/><span className="lw-c c5"/><span className="lw-c c6"/>
        </div>
      </div>
    );
  }
  if (id === "split") {
    return (
      <div className="lw-box lw-split" aria-hidden="true">
        <div className="lw-grid">
          <span className="lw-c c1"/><span className="lw-c c2"/><span className="lw-c c3"/>
          <span className="lw-c c4"/><span className="lw-c c5"/><span className="lw-c c6"/>
        </div>
        <div className="lw-agenda">
          <span/><span/><span/>
        </div>
      </div>
    );
  }
  return (
    <div className={"lw-box lw-"+id} aria-hidden="true">
      {id !== "focus" && <span className="lw-sb"/>}
      <div className="lw-grid">
        <span className="lw-c c1"/><span className="lw-c c2"/><span className="lw-c c3"/>
        <span className="lw-c c4"/><span className="lw-c c5"/><span className="lw-c c6"/>
      </div>
    </div>
  );
}

export function ThemeDialog({
  themeMode,setThemeMode,palette,setPalette,layout,updateLayout,
  wallpaper,updateWallpaper,appIcon,onUpdateAppIcon,onPinCustomIcon,isAndroid=false,isMobile=false,onPreviewSplash,onNotify,close
}) {
  const [tab,setTab]=useState("theme"); // "theme" | "layout" | "bg" | "icon"
  const [cat,setCat]=useState("all");
  const wpInputRef=useRef(null);
  const cardBgInputRef=useRef(null);
  const iconInputRef=useRef(null);
  const curLayout=layout || DEFAULT_LAYOUT;
  const curWp=wallpaper || DEFAULT_WALLPAPER;
  const curIcon=appIcon || DEFAULT_APP_ICON;
  const activePresetObj=APP_ICON_PRESETS.find(p=>p.id===curIcon.presetId) || APP_ICON_PRESETS[0];
  const wpMedia=useResolvedMedia(curWp.image);
  const cardBgMedia=useResolvedMedia(curWp.cardBgImage);

  async function onPickCustomIcon(e) {
    const file=e.target?.files?.[0];
    if(e.target) e.target.value="";
    if(!file) return;
    try {
      const dataUrl=await cropAppIconFile(file);
      onUpdateAppIcon?.({mode:"custom",presetId:curIcon.presetId||"default",customImage:dataUrl}, dataUrl);
    } catch(ex) {
      onNotify?.("error",ex?.message||"设置自定义图标失败，请换一张图片重试。");
    }
  }
  function onPickPresetIcon(presetId) {
    const png=presetId==="default" ? "" : renderPresetIconPng(presetId, 256);
    onUpdateAppIcon?.({mode:"preset",presetId,customImage:curIcon.customImage||""}, png);
  }

  async function onPickWallpaper(e) {
    const file=e.target?.files?.[0];
    if(e.target) e.target.value="";
    if(!file) return;
    try {
      if(isVideoFile(file)) {
        const ref=await saveVideoMedia("wallpaper",file,{maxBytes:42*1024*1024});
        updateWallpaper?.({image:ref});
        onNotify?.("ok","动态视频壁纸已生效！");
      } else {
        await deleteVideoMedia("wallpaper");
        const dataUrl=await compressImageFile(file,{maxSide:1280,maxBytes:420000,quality:0.82});
        updateWallpaper?.({image:dataUrl});
        onNotify?.("ok","自定义背景壁纸已生效！");
      }
    } catch(ex) {
      onNotify?.("error",ex?.message||"设置壁纸失败，请换一个图片或视频重试。");
    }
  }

  async function onPickCardBg(e) {
    const file=e.target?.files?.[0];
    if(e.target) e.target.value="";
    if(!file) return;
    try {
      if(isVideoFile(file)) {
        const ref=await saveVideoMedia("cardbg",file,{maxBytes:18*1024*1024});
        updateWallpaper?.({cardBgImage:ref});
        onNotify?.("ok","动态视频卡片背景已生效！");
      } else {
        await deleteVideoMedia("cardbg");
        const dataUrl=await compressImageFile(file,{maxSide:640,maxBytes:180000,quality:0.78});
        updateWallpaper?.({cardBgImage:dataUrl});
        onNotify?.("ok","全局课程卡片背景已生效！");
      }
    } catch(ex) {
      onNotify?.("error",ex?.message||"设置卡片背景失败，请换一个图片或视频重试。");
    }
  }
  const modes=[
    {id:"light",label:"浅色",icon:"sun"},
    {id:"auto",label:"跟随系统",icon:"monitor"},
    {id:"dark",label:"深色",icon:"moon"}
  ];
  const motifPalettes=THEME_PALETTES.filter(p=>p.group==="motif");
  const coolPalettes=THEME_PALETTES.filter(p=>p.group==="cool");
  const softPalettes=THEME_PALETTES.filter(p=>p.group==="soft");
  const cats=[
    {id:"all",label:`全部 (${THEME_PALETTES.length})`},
    {id:"motif",label:`意境元素 (${motifPalettes.length})`},
    {id:"cool",label:`酷炫机能 (${coolPalettes.length})`},
    {id:"soft",label:`少女清新 (${softPalettes.length})`}
  ];

  const renderCard=p=>{
    const active=palette===p.id;
    const pillBg=p.swatch2 ? `linear-gradient(90deg, ${p.swatch}, ${p.swatch2})` : p.swatch;
    return (
      <button
        key={p.id}
        type="button"
        role="radio"
        aria-checked={active}
        className={"theme-card"+(active?" active":"")+(p.darkPreview?" is-cool":"")}
        onClick={()=>setPalette(p.id)}
      >
        <div className="tc-preview" style={{background:p.bg}}>
          <span className="tc-side" style={{background:p.swatch,opacity:p.darkPreview?0.26:0.18}}/>
          <div className="tc-lines">
            <span className="tc-pill" style={{background:pillBg}}/>
            <span className="tc-bar" style={{background:p.swatch2||p.swatch,opacity:p.darkPreview?0.36:0.28}}/>
          </div>
          {p.id!=="apple" && (
            <span className="tc-emblem" style={{color:p.swatch2||p.swatch}}>
              <ThemeEmblem palette={p.id} size={17}/>
            </span>
          )}
        </div>
        <div className="tc-meta">
          <div className="tc-title-row">
            <span className="tc-dot" style={{background:pillBg}}/>
            <strong>{p.name}</strong>
          </div>
        </div>
        {active && <span className="tc-check" aria-hidden="true"><Icon name="check" size={12}/></span>}
      </button>
    );
  };

  return <Dialog title="主题、布局与图标" close={close} className="theme-dialog">
    <input ref={wpInputRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" style={{display:"none"}} onChange={onPickWallpaper}/>
    <input ref={cardBgInputRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" style={{display:"none"}} onChange={onPickCardBg}/>
    <input ref={iconInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/*" style={{display:"none"}} onChange={onPickCustomIcon}/>
    <div className="theme-box">
      <div className="theme-top-tabs four-cols" role="tablist" aria-label="外观分类">
        <button type="button" role="tab" aria-selected={tab==="theme"} className={tab==="theme"?"active":""} onClick={()=>setTab("theme")}>
          <Icon name="palette" size={14}/><span>配色</span>
        </button>
        <button type="button" role="tab" aria-selected={tab==="layout"} className={tab==="layout"?"active":""} onClick={()=>setTab("layout")}>
          <Icon name="grid" size={14}/><span>布局</span>
        </button>
        <button type="button" role="tab" aria-selected={tab==="bg"} className={tab==="bg"?"active":""} onClick={()=>setTab("bg")}>
          <Icon name="image" size={14}/><span>壁纸</span>
        </button>
        <button type="button" role="tab" aria-selected={tab==="icon"} className={tab==="icon"?"active":""} onClick={()=>setTab("icon")}>
          <Icon name="sparkle" size={14}/><span>图标</span>
        </button>
      </div>

      {tab==="theme" ? (
        <div key="tab-theme" className="theme-box">
          <div className="theme-sec">
            <span className="theme-sec-label">明暗外观</span>
            <div className="theme-mode-seg" role="radiogroup" aria-label="明暗模式">
              {modes.map(m=>(
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={themeMode===m.id}
                  className={themeMode===m.id?"active":""}
                  onClick={()=>setThemeMode(m.id)}
                >
                  <Icon name={m.icon} size={14}/>
                  <span>{m.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="theme-cat-bar" role="tablist" aria-label="主题分类">
            {cats.map(c=>(
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={cat===c.id}
                className={"theme-cat-pill"+(cat===c.id?" active":"")}
                onClick={()=>setCat(c.id)}
              >
                {c.label}
              </button>
            ))}
            {themeMode!=="dark" && (
              <button type="button" className="theme-dark-tip" onClick={()=>setThemeMode("dark")}>
                <Icon name="moon" size={11}/><span>切至深色</span>
              </button>
            )}
          </div>

          {(cat==="all" || cat==="motif") && <div className="theme-sec">
            <span className="theme-sec-label">意境与特色元素</span>
            <div className="theme-grid" role="radiogroup" aria-label="意境元素主题">
              {motifPalettes.map(renderCard)}
            </div>
          </div>}

          {(cat==="all" || cat==="cool") && <div className="theme-sec">
            <span className="theme-sec-label">酷炫与机能风</span>
            <div className="theme-grid" role="radiogroup" aria-label="酷炫配色主题">
              {coolPalettes.map(renderCard)}
            </div>
          </div>}

          {(cat==="all" || cat==="soft") && <div className="theme-sec">
            <span className="theme-sec-label">少女与清新经典</span>
            <div className="theme-grid" role="radiogroup" aria-label="少女与经典配色主题">
              {softPalettes.map(renderCard)}
            </div>
          </div>}
        </div>
      ) : tab==="layout" ? (
        <div key="tab-layout" className="theme-box">
          <div className="theme-sec">
            <span className="theme-sec-label">排版架构</span>
            <div className="theme-grid" role="radiogroup" aria-label="排版风格">
              {LAYOUT_PRESETS.map(lp=>{
                const active=curLayout.preset===lp.id;
                return (
                  <button
                    key={lp.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={"theme-card layout-card"+(active?" active":"")}
                    onClick={()=>updateLayout?.({preset:lp.id})}
                  >
                    <LayoutWireframe id={lp.id}/>
                    <div className="tc-meta">
                      <strong>{lp.name}</strong>
                    </div>
                    {active && <span className="tc-check" aria-hidden="true"><Icon name="check" size={12}/></span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="theme-sec">
            <span className="theme-sec-label">卡片样式</span>
            <div className="card-style-grid six-cols" role="radiogroup" aria-label="课程卡片样式">
              {CARD_STYLES.map(cs=>{
                const active=curLayout.cardStyle===cs.id;
                return (
                  <button
                    key={cs.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={"cs-card"+(active?" active":"")}
                    onClick={()=>updateLayout?.({cardStyle:cs.id})}
                  >
                    <span className={"cs-sample cs-"+cs.id}>高数</span>
                    <strong>{cs.name}</strong>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="theme-sec">
            <span className="theme-sec-label">周表列显示</span>
            <div className="theme-mode-seg" role="radiogroup" aria-label="周表列模式">
              {WEEKEND_MODES.map(wm=>(
                <button
                  key={wm.id}
                  type="button"
                  role="radio"
                  aria-checked={curLayout.weekendMode===wm.id}
                  className={curLayout.weekendMode===wm.id?"active":""}
                  onClick={()=>updateLayout?.({weekendMode:wm.id})}
                >
                  <span>{wm.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="layout-pair-row">
            <div className="theme-sec">
              <span className="theme-sec-label">文字对齐</span>
              <div className="theme-mode-seg two-col" role="radiogroup" aria-label="文字对齐">
                {TEXT_ALIGNS.map(ta=>(
                  <button
                    key={ta.id}
                    type="button"
                    role="radio"
                    aria-checked={curLayout.textAlign===ta.id}
                    className={curLayout.textAlign===ta.id?"active":""}
                    onClick={()=>updateLayout?.({textAlign:ta.id})}
                  >
                    <span>{ta.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="theme-sec">
              <span className="theme-sec-label">卡片圆角</span>
              <div className="theme-mode-seg" role="radiogroup" aria-label="卡片圆角">
                {RADIUS_MODES.map(rm=>(
                  <button
                    key={rm.id}
                    type="button"
                    role="radio"
                    aria-checked={curLayout.radius===rm.id}
                    className={curLayout.radius===rm.id?"active":""}
                    onClick={()=>updateLayout?.({radius:rm.id})}
                  >
                    <span>{rm.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="layout-pair-row">
            <div className="theme-sec">
              <span className="theme-sec-label">课表字号</span>
              <div className="theme-mode-seg" role="radiogroup" aria-label="课表字号">
                {FONT_SCALES.map(fs=>(
                  <button
                    key={fs.id}
                    type="button"
                    role="radio"
                    aria-checked={curLayout.fontScale===fs.id}
                    className={curLayout.fontScale===fs.id?"active":""}
                    onClick={()=>updateLayout?.({fontScale:fs.id})}
                  >
                    <span>{fs.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="theme-sec">
              <span className="theme-sec-label">网格线风格</span>
              <div className="theme-mode-seg" role="radiogroup" aria-label="网格线风格">
                {GRID_LINES.map(gl=>(
                  <button
                    key={gl.id}
                    type="button"
                    role="radio"
                    aria-checked={curLayout.gridLines===gl.id}
                    className={curLayout.gridLines===gl.id?"active":""}
                    onClick={()=>updateLayout?.({gridLines:gl.id})}
                  >
                    <span>{gl.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!isMobile && curLayout.preset!=="topbar" && <div className="theme-sec">
            <span className="theme-sec-label">桌面侧边栏位置</span>
            <div className="theme-mode-seg two-col" role="radiogroup" aria-label="侧边栏位置">
              <button
                type="button"
                role="radio"
                aria-checked={curLayout.sidebarPos!=="right"}
                className={curLayout.sidebarPos!=="right"?"active":""}
                onClick={()=>updateLayout?.({sidebarPos:"left"})}
              >
                <span>经典左侧</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={curLayout.sidebarPos==="right"}
                className={curLayout.sidebarPos==="right"?"active":""}
                onClick={()=>updateLayout?.({sidebarPos:"right"})}
              >
                <span>反转右侧</span>
              </button>
            </div>
          </div>}

          <div className="theme-sec">
            <span className="theme-sec-label">显示与动效</span>
            <div className="layout-toggles">
              <label className="layout-toggle-row">
                <strong>液态玻璃质感</strong>
                <input
                  type="checkbox"
                  checked={Boolean(curLayout.liquidGlass)}
                  onChange={e=>updateLayout?.({liquidGlass:e.target.checked})}
                />
              </label>
              <div className="layout-toggle-row">
                <div style={{display:"flex",alignItems:"center",gap:8}}>
                  <strong>开屏水滴动画</strong>
                  {onPreviewSplash && (
                    <button type="button" className="inline-link" onClick={onPreviewSplash}>预览</button>
                  )}
                </div>
                <input
                  type="checkbox"
                  aria-label="开屏水滴动画"
                  checked={curLayout.splashAnim!==false && !curLayout.reduceMotion}
                  disabled={Boolean(curLayout.reduceMotion)}
                  onChange={e=>updateLayout?.({splashAnim:e.target.checked})}
                />
              </div>
              <label className="layout-toggle-row">
                <strong>关闭全部界面动效</strong>
                <input
                  type="checkbox"
                  checked={Boolean(curLayout.reduceMotion)}
                  onChange={e=>updateLayout?.({reduceMotion:e.target.checked})}
                />
              </label>
              {!curLayout.reduceMotion && (
                <div className="wp-sliders" style={{marginTop:6,padding:"10px 12px",borderRadius:12,background:"var(--fill-subtle, rgba(120,120,128,0.06))"}}>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
                    <span className="theme-sec-label" style={{margin:0}}>动效精调</span>
                    <button
                      type="button"
                      className="inline-link"
                      onClick={()=>updateLayout?.({motionSpeed:1,motionSmoothness:65,motionIntensity:100,motionTrail:35})}
                    >
                      恢复默认
                    </button>
                  </div>
                  <label className="wp-slider">
                    <span>动画速度 <b>{Number(curLayout.motionSpeed||1).toFixed(2).replace(/\.00$/,"").replace(/(\.\d)0$/,"$1")}×</b></span>
                    <input
                      type="range" min="0.5" max="2" step="0.05"
                      value={Number(curLayout.motionSpeed||1)}
                      onChange={e=>updateLayout?.({motionSpeed:Number(e.target.value)})}
                    />
                  </label>
                  <label className="wp-slider">
                    <span>丝滑程度 <b>{Math.round(Number.isFinite(Number(curLayout.motionSmoothness)) ? Number(curLayout.motionSmoothness) : 65)}%</b></span>
                    <input
                      type="range" min="0" max="100" step="5"
                      value={Math.round(Number.isFinite(Number(curLayout.motionSmoothness)) ? Number(curLayout.motionSmoothness) : 65)}
                      onChange={e=>updateLayout?.({motionSmoothness:Number(e.target.value)})}
                    />
                  </label>
                  <label className="wp-slider">
                    <span>过渡效果程度 <b>{Math.round(Number.isFinite(Number(curLayout.motionIntensity)) ? Number(curLayout.motionIntensity) : 100)}%</b></span>
                    <input
                      type="range" min="20" max="150" step="5"
                      value={Math.round(Number.isFinite(Number(curLayout.motionIntensity)) ? Number(curLayout.motionIntensity) : 100)}
                      onChange={e=>updateLayout?.({motionIntensity:Number(e.target.value)})}
                    />
                  </label>
                  <label className="wp-slider">
                    <span>拖影效果 <b>{Math.round(Number.isFinite(Number(curLayout.motionTrail)) ? Number(curLayout.motionTrail) : 35)}%</b></span>
                    <input
                      type="range" min="0" max="100" step="5"
                      value={Math.round(Number.isFinite(Number(curLayout.motionTrail)) ? Number(curLayout.motionTrail) : 35)}
                      onChange={e=>updateLayout?.({motionTrail:Number(e.target.value)})}
                    />
                  </label>
                </div>
              )}
              <label className="layout-toggle-row">
                <strong>显示教师姓名</strong>
                <input
                  type="checkbox"
                  checked={Boolean(curLayout.showTeacher)}
                  onChange={e=>updateLayout?.({showTeacher:e.target.checked})}
                />
              </label>
              <label className="layout-toggle-row">
                <strong>显示上下课时间</strong>
                <input
                  type="checkbox"
                  checked={curLayout.showTime!==false}
                  onChange={e=>updateLayout?.({showTime:e.target.checked})}
                />
              </label>
              <label className="layout-toggle-row">
                <strong>隐藏午休 / 晚休横条</strong>
                <input
                  type="checkbox"
                  checked={Boolean(curLayout.hideBreaks)}
                  onChange={e=>updateLayout?.({hideBreaks:e.target.checked})}
                />
              </label>
            </div>
          </div>
        </div>
      ) : tab==="bg" ? (
        <div key="tab-bg" className="theme-box">
          <div className="theme-sec">
            <span className="theme-sec-label">动态背景</span>
            <div className="dyn-chip-grid" role="radiogroup" aria-label="动态背景效果">
              {BG_MOTIONS.map(m=>(
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={curWp.bgMotion===m.id}
                  className={"dyn-chip"+(curWp.bgMotion===m.id?" active":"")}
                  onClick={()=>updateWallpaper?.({bgMotion:m.id})}
                >
                  {m.name}
                </button>
              ))}
            </div>
          </div>

          <div className="theme-sec">
            <span className="theme-sec-label">动态课程卡片</span>
            <div className="dyn-chip-grid five-cols" role="radiogroup" aria-label="动态课程卡片效果">
              {CARD_MOTIONS.map(m=>(
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={curLayout.cardMotion===m.id}
                  className={"dyn-chip"+(curLayout.cardMotion===m.id?" active":"")}
                  onClick={()=>updateLayout?.({cardMotion:m.id})}
                >
                  {m.name}
                </button>
              ))}
            </div>
          </div>

          <div className="theme-sec">
            <span className="theme-sec-label">应用背景壁纸</span>
            <div className="wp-card">
              <div className="wp-thumb" style={!wpMedia.isVideo && wpMedia.url?{backgroundImage:`url(${wpMedia.url})`}:{}}>
                {wpMedia.isVideo && wpMedia.url && <video className="wp-thumb-video" src={wpMedia.url} autoPlay loop muted playsInline/>}
                {!curWp.image && <span>图片 / GIF / 视频</span>}
              </div>
              <div className="wp-acts">
                <button type="button" className="btn-primary sm" onClick={()=>wpInputRef.current?.click()}>
                  <Icon name="image" size={13}/><span>{curWp.image?"更换壁纸":"选择图片 / 视频"}</span>
                </button>
                {curWp.image && (
                  <button type="button" className="btn-ghost sm" onClick={()=>{deleteVideoMedia(curWp.image);updateWallpaper?.({image:""});}}>清除壁纸</button>
                )}
              </div>
            </div>
            <div className="wp-sliders">
              <label className="wp-slider-row">
                <span>背景模糊度 <b>{curWp.blur}px</b></span>
                <input type="range" min="0" max="20" step="1" value={curWp.blur} onChange={e=>updateWallpaper?.({blur:Number(e.target.value)})}/>
              </label>
              <label className="wp-slider-row">
                <span>壁纸蒙版浓淡 <b>{curWp.dim}%</b></span>
                <input type="range" min="0" max="80" step="2" value={curWp.dim} onChange={e=>updateWallpaper?.({dim:Number(e.target.value)})}/>
              </label>
              <label className="wp-slider-row">
                <span>课程卡片不透明度 <b>{curWp.cardOpacity}%</b></span>
                <input type="range" min="40" max="100" step="2" value={curWp.cardOpacity} onChange={e=>updateWallpaper?.({cardOpacity:Number(e.target.value)})}/>
              </label>
            </div>
          </div>

          <div className="theme-sec">
            <span className="theme-sec-label">全局课程卡片背景图</span>
            <div className="wp-card">
              <div className="wp-thumb sm" style={!cardBgMedia.isVideo && cardBgMedia.url?{backgroundImage:`url(${cardBgMedia.url})`}:{}}>
                {cardBgMedia.isVideo && cardBgMedia.url && <video className="wp-thumb-video" src={cardBgMedia.url} autoPlay loop muted playsInline/>}
                {!curWp.cardBgImage && <span>图片 / GIF / 视频</span>}
              </div>
              <div className="wp-acts">
                <button type="button" className="btn-primary sm" onClick={()=>cardBgInputRef.current?.click()}>
                  <Icon name="image" size={13}/><span>{curWp.cardBgImage?"更换卡片背景":"选择图片 / 视频"}</span>
                </button>
                {curWp.cardBgImage && (
                  <button type="button" className="btn-ghost sm" onClick={()=>{deleteVideoMedia(curWp.cardBgImage);updateWallpaper?.({cardBgImage:""});}}>清除</button>
                )}
              </div>
            </div>
            {curWp.cardBgImage && (
              <div className="wp-sliders">
                <label className="wp-slider-row">
                  <span>卡片背景暗化 <b>{curWp.cardBgDim}%</b></span>
                  <input type="range" min="10" max="85" step="5" value={curWp.cardBgDim} onChange={e=>updateWallpaper?.({cardBgDim:Number(e.target.value)})}/>
                </label>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="icon-studio-pane">
          <div className="icon-current-card">
            <div className="icon-current-preview">
              {curIcon.mode==="custom" && curIcon.customImage
                ? <img src={curIcon.customImage} alt="当前自定义图标"/>
                : <PresetIconSvg preset={activePresetObj} size={58}/>}
            </div>
            <div className="icon-current-meta">
              <strong>{curIcon.mode==="custom" ? "自定义图片图标" : `${activePresetObj.name} · 预设图标`}</strong>
              <span>{isAndroid ? "预设直切桌面图标 · 自定义可添加到桌面" : "实时同步窗口、任务栏与托盘图标"}</span>
            </div>
          </div>

          <div className="theme-section">
            <div className="theme-section-head"><span>预设图标（6 款）</span></div>
            <div className="icon-preset-grid" role="radiogroup" aria-label="应用预设图标">
              {APP_ICON_PRESETS.map(p=>{
                const active=curIcon.mode==="preset" && curIcon.presetId===p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={"icon-preset-card"+(active?" active":"")}
                    onClick={()=>onPickPresetIcon(p.id)}
                  >
                    <PresetIconSvg preset={p} size={50}/>
                    <strong>{p.name}</strong>
                    <small>{p.desc}</small>
                    {active && <span className="tc-check" aria-hidden="true"><Icon name="check" size={11}/></span>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="theme-section">
            <div className="theme-section-head"><span>自定义图片图标</span></div>
            <div className="icon-custom-bar">
              <button type="button" className="btn-primary sm" onClick={()=>iconInputRef.current?.click()}>
                <Icon name="image" size={13}/><span>{curIcon.customImage ? "更换自定义图片" : "上传自定义图片"}</span>
              </button>
              {isAndroid && curIcon.customImage && (
                <button type="button" className="btn-ghost sm" onClick={()=>onPinCustomIcon?.("广职课表", curIcon.customImage)}>
                  <Icon name="plus" size={13}/><span>添加到手机桌面</span>
                </button>
              )}
              {(curIcon.mode==="custom" || curIcon.presetId!=="default") && (
                <button type="button" className="btn-ghost sm" onClick={()=>onPickPresetIcon("default")}>恢复默认</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
    <footer>
      {tab==="layout" && (
        <button type="button" className="btn-ghost" style={{marginRight:"auto"}} onClick={()=>updateLayout?.({...DEFAULT_LAYOUT})}>恢复默认排版</button>
      )}
      {tab==="bg" && (curWp.image || curWp.cardBgImage || curWp.cardOpacity!==92 || curWp.bgMotion!=="none" || curLayout.cardMotion!=="none") && (
        <button type="button" className="btn-ghost" style={{marginRight:"auto"}} onClick={()=>{deleteVideoMedia("wallpaper");deleteVideoMedia("cardbg");updateWallpaper?.({...DEFAULT_WALLPAPER});updateLayout?.({cardMotion:"none"});}}>恢复默认背景</button>
      )}
      {tab==="icon" && (curIcon.mode==="custom" || curIcon.presetId!=="default") && (
        <button type="button" className="btn-ghost" style={{marginRight:"auto"}} onClick={()=>onPickPresetIcon("default")}>恢复默认图标</button>
      )}
      <button type="button" className="btn-primary" onClick={close}>完成</button>
    </footer>
  </Dialog>;
}

