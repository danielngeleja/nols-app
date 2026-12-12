import { apiUploadFile } from "@nolsaf/native-ui";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
export async function uploadLongStayPhotos(token:string){
 const permission=await ImagePicker.requestMediaLibraryPermissionsAsync();if(!permission.granted)throw new Error("Allow photo access to add condition evidence.");
 const picked=await ImagePicker.launchImageLibraryAsync({mediaTypes:["images"],allowsMultipleSelection:true,selectionLimit:12,quality:0.8});if(picked.canceled)return [];
 if(picked.assets.length>12)throw new Error("Choose up to 12 condition photos.");
 const files=[];
 for(const asset of picked.assets){
  const type=asset.mimeType||(asset.uri.toLowerCase().endsWith(".png")?"image/png":/\.jpe?g$/i.test(asset.uri)?"image/jpeg":"");
  if(!["image/jpeg","image/png"].includes(type))throw new Error("Choose JPG or PNG photos.");
  let size=asset.fileSize;if(size==null){const info=await FileSystem.getInfoAsync(asset.uri);if(info.exists&&"size"in info)size=info.size;}
  if(size==null||!Number.isFinite(size)||size<=0||size>2*1024*1024)throw new Error("Use JPG or PNG photos up to 2 MB each.");
  files.push({uri:asset.uri,name:asset.fileName||`condition-${files.length+1}.${type==="image/png"?"png":"jpg"}`,type});
 }
 const urls:string[]=[];
 for(const file of files){const uploaded=await apiUploadFile<{secure_url?:string}>("/api/uploads/cloudinary/upload?folder=uploads",{token,file,fields:{folder:"uploads"}});if(!uploaded.secure_url||!/^https:\/\//.test(uploaded.secure_url))throw new Error("A condition photo upload was not confirmed. Try again.");urls.push(uploaded.secure_url);}
 return urls;
}
