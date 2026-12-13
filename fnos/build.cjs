"use strict";
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),zlib=require("node:zlib");
const root=path.resolve(__dirname,".."), dist=path.join(root,"dist");
const pkg=require("../package.json");
fs.mkdirSync(dist,{recursive:true});
const stage=fs.mkdtempSync(path.join(dist,"fnos-stage-"));
const run=(bin,args,opts={})=>{const r=cp.spawnSync(bin,args,{stdio:"inherit",...opts});if(r.error||r.status!==0)throw r.error||Error(bin+" failed");};
const put=(rel,content,mode)=>{const file=path.join(stage,rel);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content,{mode});};
const copy=(src,dest)=>put(dest,fs.readFileSync(path.join(root,src)));
try{
 run(process.execPath,[path.join(root,"ui/build.cjs")]);
 put("manifest",`appname=gzschedule
version=${pkg.version}
display_name=广职课表
desc=校园课表与学习助手
maintainer=violet27chen
distributor=violet27chen
platform=all
source=thirdparty
desktop_uidir=ui
desktop_applaunchname=gzschedule.main
install_dep_apps=nodejs_v22
os_min_version=1.1.3100
ctl_stop=true
`);
 put("config/privilege",JSON.stringify({defaults:{"run-as":"package"},username:"gzschedule",groupname:"gzschedule"},null,4));
 put("config/resource","{}");
 put("app/ui/config",JSON.stringify({".url":{"gzschedule.main":{title:"广职课表",icon:"images/icon_{0}.png",type:"iframe",protocol:"",gatewayPrefix:"/app/gzschedule",gatewaySocket:"app.sock",url:"/app/gzschedule",allUsers:true}}},null,4));
 for(const f of ["schoolClient.cjs","termClock.cjs","shareClient.cjs","chaoxingClient.cjs","notifier.cjs","updater.cjs"])copy("electron/"+f,"app/"+f);
 for(const f of ["server.cjs","bridge.js"])copy("fnos/"+f,"app/"+f);
 put("app/version.json",JSON.stringify({version:pkg.version}));
 copy("ui/bundle.html","app/bundle.html");copy("LICENSE","LICENSE");
 for(const sz of [64,256]){copy(`fnos/icon_${sz}.png`,sz===64?"ICON.PNG":"ICON_256.PNG");copy(`fnos/icon_${sz}.png`,`app/ui/images/icon_${sz}.png`);}
 put("cmd/main",fs.readFileSync(path.join(root,"fnos/main.sh"),"utf8").replace(/\r\n/g,"\n"),0o755);
 for(const name of ["install_init","install_callback","uninstall_init","uninstall_callback","upgrade_callback","config_init","config_callback"])put("cmd/"+name,"#!/bin/sh\nexit 0\n",0o755);
 put("cmd/upgrade_init",'#!/bin/sh\n"$(dirname "$0")/main" stop\n',0o755);
 for(const name of ["install","uninstall","upgrade","config"])put("wizard/"+name,"[]");
 const tool=process.env.FNPACK_BIN||"fnpack";
 run(tool,["build","--directory",stage],{cwd:stage});
 const files=fs.readdirSync(stage).filter(f=>f.endsWith(".fpk"));
 if(files.length!==1)throw Error("fnpack did not produce one FPK");
 const src=path.join(stage,files[0]),dest=path.join(dist,"guangzhi-schedule-fnos-all.fpk");
 // Windows fnpack records scripts as 0666; restore executable bits in the unsigned outer tar.
 if(process.platform==="win32"){
   const tar=zlib.gunzipSync(fs.readFileSync(src));
   for(let off=0;off+512<=tar.length;){const h=tar.subarray(off,off+512);if(h.every(b=>b===0))break;
     const name=h.subarray(0,100).toString().split("\0")[0];const size=parseInt(h.subarray(124,136).toString(),8)||0;
     if(/^cmd\/[^/]+$/.test(name)){h.write("0000755\0",100,"ascii");h.fill(32,148,156);const sum=h.reduce((a,b)=>a+b,0);h.write(sum.toString(8).padStart(6,"0")+"\0 ",148,"ascii");}
     off+=512+Math.ceil(size/512)*512;
   }
   fs.writeFileSync(dest,zlib.gzipSync(tar));
 }else fs.copyFileSync(src,dest);
 console.log("dist/guangzhi-schedule-fnos-all.fpk");
}finally{fs.rmSync(stage,{recursive:true,force:true});}
