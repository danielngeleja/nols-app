import * as FileSystem from "expo-file-system/legacy";
import { Platform, Share } from "react-native";
export async function saveReportCsv(filename:string,content:string){
  if(Platform.OS==="web"){const url=URL.createObjectURL(new Blob([content],{type:"text/csv;charset=utf-8"}));const link=document.createElement("a");link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);return true;}
  if(Platform.OS==="android"){const permission=await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();if(!permission.granted)return false;const uri=await FileSystem.StorageAccessFramework.createFileAsync(permission.directoryUri,filename,"text/csv");await FileSystem.writeAsStringAsync(uri,content,{encoding:FileSystem.EncodingType.UTF8});return true;}
  if(!FileSystem.cacheDirectory)throw new Error("Report storage is unavailable.");
  const uri=FileSystem.cacheDirectory+filename;await FileSystem.writeAsStringAsync(uri,content,{encoding:FileSystem.EncodingType.UTF8});const result=await Share.share({url:uri,title:"NoLSAF report"});return result.action!==Share.dismissedAction;
}
