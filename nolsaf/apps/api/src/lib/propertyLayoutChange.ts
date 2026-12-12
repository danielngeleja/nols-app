function stable(value:unknown):unknown {
  if(typeof value==="string"){try{return stable(JSON.parse(value));}catch{return value;}}
  if(Array.isArray(value))return value.map(stable);
  if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,stable(item)]));
  return value;
}
/** A rules-only whole-listing PUT must not replace the owner's saved floor plan. */
export function shouldRegeneratePropertyLayout(before:unknown,after:unknown,explicit=false){
  if(explicit)return true;
  if(!Array.isArray(after))return false;
  return JSON.stringify(stable(before??[]))!==JSON.stringify(stable(after));
}
