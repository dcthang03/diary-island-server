// Chỉ metadata giả trong tiến trình kiểm thử, không có tệp hình ảnh hoặc kết nối CAR thật.
export function clips(characterId){
 return ['idle','walk','run','wave','dance','clap','rest'].map((animationKey,i)=>({
  characterId,animationKey,animationId:characterId+'_'+animationKey,animationName:animationKey,
  animationCategory:'action',enabled:true,status:'published',assetVersion:2,
  metadata:{format:'car-atlas-v1',action:{interruptible:animationKey!=='rest'}},
  directions:16,sourceFps:24,frameCount:12,duration:.5,loop:!['wave','clap'].includes(animationKey),
  defaultAnimationPlaybackSpeed:1,defaultMovementSpeed:0,
  spriteJsonUrl:'fixture/atlas.json',checksum:String(i).repeat(64),
  pages:[{path:'fixture/page.webp',checksum:'a'.repeat(64)}]
 }))
}
