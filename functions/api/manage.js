import { requireAdmin } from "../_lib/auth.js";
import { addActivity, createId, findObjectById, findTrashObjectById, hashText, json, objectId, objectName, readJsonObject, sanitizeAlias, sanitizeFilename, sanitizeFolder, updateObjectMetadata, writeJsonObject } from "../_lib/files.js";
// Historical aliases stay reserved while their owner is in My Drive.
// Deleted or trashed owners can be replaced explicitly, without deleting files.
async function setAlias(bucket,alias,id,{reclaim=false}={}){
  if(!alias)return true;
  const key=`_mx/aliases/${alias}.json`;
  for(let attempt=0;attempt<4;attempt++){
    const marker=await bucket.get(key);
    let existing=null;
    if(marker){
      existing=JSON.parse(await marker.text());
      if(existing?.id===id)return true;
      if(!existing?.id||!reclaim)return false;
      if(await findObjectById(bucket,existing.id))return false;
    }
    // Compare-and-swap prevents two requests from claiming the same alias.
    const result=await bucket.put(key,JSON.stringify({id,alias,updatedAt:new Date().toISOString()}),{
      httpMetadata:{contentType:"application/json; charset=utf-8"},
      onlyIf:marker?{etagMatches:marker.etag}:{etagDoesNotMatch:"*"}
    });
    if(result)return true;
  }
  return (await readJsonObject(bucket,key,null))?.id===id;
}
async function moveToTrash(bucket,object){const source=await bucket.get(object.key);if(!source)throw new Error("File body not found.");const id=objectId(object),name=objectName(object),key=`_mx/trash/${id}/${name}`;await bucket.put(key,source.body,{httpMetadata:source.httpMetadata,customMetadata:{...(source.customMetadata||{}),trashedAt:new Date().toISOString()}});await bucket.delete(object.key)}
async function restoreFromTrash(bucket,object){const source=await bucket.get(object.key);if(!source)throw new Error("Trash file body not found.");const id=objectId(object),name=objectName(object),metadata={...(source.customMetadata||{})};delete metadata.trashedAt;await bucket.put(`${id}/${name}`,source.body,{httpMetadata:source.httpMetadata,customMetadata:metadata});await bucket.delete(object.key)}
async function listAll(bucket){const objects=[];let cursor;do{const page=await bucket.list({limit:1000,cursor,include:["httpMetadata","customMetadata"]});objects.push(...page.objects);cursor=page.truncated?page.cursor:undefined}while(cursor);return objects}
export async function onRequest({request,env}){const denied=requireAdmin(request,env);if(denied)return denied;if(!env.FILES)return json({error:"R2 binding FILES is not configured."},500);const url=new URL(request.url),action=url.searchParams.get("action")||"";try{
if(request.method==="GET"&&action==="activity"){const page=await env.FILES.list({prefix:"_mx/activity/",limit:100}),items=[];for(const obj of page.objects.sort((a,b)=>b.key.localeCompare(a.key)).slice(0,60)){const item=await readJsonObject(env.FILES,obj.key,null);if(item)items.push(item)}return json({items})}
if(request.method==="POST"&&action==="folder"){const body=await request.json(),name=sanitizeFolder(body.name);if(!name)return json({error:"Folder name is required."},400);const id=sanitizeAlias(name)||createId(),folder={id,name,createdAt:new Date().toISOString()};await writeJsonObject(env.FILES,`_mx/folders/${id}.json`,folder);await addActivity(env.FILES,"folder.created",{name});return json({ok:true,folder})}
if(request.method==="POST"&&action==="folder-delete"){const body=await request.json(),name=sanitizeFolder(body.name);if(!name)return json({error:"Folder name is required."},400);const objects=await listAll(env.FILES),folderObject=objects.find(o=>o.key.startsWith("_mx/folders/")&&o.key.endsWith(".json")&&o.customMetadata?.name===name);let folderKey=folderObject?.key||"";if(!folderKey){for(const object of objects.filter(o=>o.key.startsWith("_mx/folders/")&&o.key.endsWith(".json"))){const value=await readJsonObject(env.FILES,object.key,null);if(value?.name===name){folderKey=object.key;break}}}if(!folderKey)return json({error:"Folder not found."},404);const affected=objects.filter(o=>!o.key.startsWith("_mx/")&&o.customMetadata?.folder===name);for(const object of affected)await updateObjectMetadata(env.FILES,object,{folder:""});await env.FILES.delete(folderKey);await addActivity(env.FILES,"folder.deleted",{name,movedFiles:affected.length});return json({ok:true,movedFiles:affected.length})}
if(request.method==="POST"&&action==="update"){const body=await request.json(),object=await findObjectById(env.FILES,body.id);if(!object)return json({error:"File not found."},404);const current=object.customMetadata||{},changes={};if(Object.prototype.hasOwnProperty.call(body,"folder"))changes.folder=sanitizeFolder(body.folder);if(Object.prototype.hasOwnProperty.call(body,"isPublic"))changes.public=body.isPublic?"1":"0";if(Object.prototype.hasOwnProperty.call(body,"expiresAt"))changes.expiresAt=String(body.expiresAt||"").slice(0,40);if(Object.prototype.hasOwnProperty.call(body,"password"))changes.passwordHash=body.password?await hashText(body.password):"";if(Object.prototype.hasOwnProperty.call(body,"linkLocked"))changes.linkLocked=body.linkLocked===true?"1":"";
if(Object.prototype.hasOwnProperty.call(body,"alias")){
 const raw=String(body.alias||"").trim(),alias=sanitizeAlias(raw);
 if(raw&&alias!==raw)return json({error:"Use 1–64 lowercase letters, numbers, hyphens or underscores."},400);
 if(current.linkLocked==="1"&&alias!==(current.alias||""))return json({error:"Unlock and save the link before changing its name."},409);
 if(alias&&alias!==(current.alias||"")){
  if(alias===String(body.id)||/^[a-f0-9]{10}$/.test(alias)||await findObjectById(env.FILES,alias)||await findTrashObjectById(env.FILES,alias))return json({error:"This link name is reserved."},409);
  if(!await setAlias(env.FILES,alias,objectId(object),{reclaim:true}))return json({error:"That custom link is already in use."},409);
 }
 changes.alias=alias;
}const result=await updateObjectMetadata(env.FILES,object,changes,body.name||null);await addActivity(env.FILES,"file.updated",{id:body.id,name:body.name||objectName(object)});return json({ok:true,key:result.key})}
if(request.method==="POST"&&action==="trash"){const{id}=await request.json(),object=await findObjectById(env.FILES,id);if(!object)return json({error:"File not found."},404);if(object.customMetadata?.linkLocked==="1")return json({error:"Unlock the permanent link before moving this file to Trash."},409);await moveToTrash(env.FILES,object);await addActivity(env.FILES,"file.trashed",{id,name:objectName(object)});return json({ok:true})}
if(request.method==="POST"&&action==="restore"){const{id}=await request.json(),object=await findTrashObjectById(env.FILES,id);if(!object)return json({error:"Trash item not found."},404);const alias=object.customMetadata?.alias;if(alias&&!await setAlias(env.FILES,alias,objectId(object)))return json({error:"The original custom link is reserved by another file."},409);await restoreFromTrash(env.FILES,object);await addActivity(env.FILES,"file.restored",{id,name:objectName(object)});return json({ok:true})}
if(request.method==="POST"&&action==="purge"){const{id}=await request.json(),object=await findTrashObjectById(env.FILES,id);if(!object)return json({error:"Trash item not found."},404);await env.FILES.delete(object.key);await addActivity(env.FILES,"file.deleted",{id,name:objectName(object)});return json({ok:true})}
if(request.method==="POST"&&action==="url"){const body=await request.json();let sourceUrl;try{sourceUrl=new URL(body.url)}catch{return json({error:"Enter a valid URL."},400)}if(!/^https?:$/.test(sourceUrl.protocol))return json({error:"Only http/https URLs are supported."},400);const response=await fetch(sourceUrl.toString(),{redirect:"follow"});if(!response.ok||!response.body)return json({error:`Remote server returned ${response.status}.`},400);const urlName=decodeURIComponent(sourceUrl.pathname.split("/").pop()||"download"),name=sanitizeFilename(body.name||urlName||"download"),id=createId(),key=`${id}/${name}`;await env.FILES.put(key,response.body,{httpMetadata:{contentType:response.headers.get("content-type")||"application/octet-stream"},customMetadata:{originalName:name,createdAt:new Date().toISOString(),public:"1"}});await addActivity(env.FILES,"file.remote_upload",{id,name,url:sourceUrl.toString()});return json({ok:true,id,url:`/f/${id}`})}
return json({error:"Unsupported action."},405)}catch(error){return json({error:error?.message||String(error)},500)}}
