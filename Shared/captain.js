import { CharacterEntity, IdleController } from './character.js?v=013605594ba1a8c5'

export const captain={
 id:'NPC_001',type:'npc',name:'Captain Arthur Whitmore',age:80,
 nationality:'British',hometown:'Falmouth, Cornwall, England',
 occupation:'Retired Merchant Ship Captain',
 greeting:'Welcome to Diary Island. I hope the sea has treated you kindly.',
 height:1.75,direction:'SW',atlas:'assets/characters/captain'
}

// Calibrated against the 1848 x 1100 quay pass. Convert its deck plane to
// the same world metres as the rest of the island. Do not move the map.
const unit=quayBox.width/1848/4
const point=([x,y])=>[quayBox.x/4+x*unit,quayBox.y/4+y*unit]
const origin=invert(point([932.8,571]))
export const onDeck=([x,y])=>plus(origin,[x,y],.25)
export const spawn=onDeck([22,65])
export function makeCaptain(index,atlas){
 const actor=new CharacterEntity({...captain,position:spawn,
  id:index?captain.id+'-'+index:captain.id},new IdleController(),atlas)
 if(index)actor.update(index*17.37%76)
 return actor
}

// The quay is baked into a single sprite. Reuse only its foreground pixels
// where a walker passes behind freight or the port office.
function mask(a,b,pixels){
 const [x,y]=onDeck([a,b])
 return {outline:pixels.map(point),behind:actor=>actor.position[0]<x||actor.position[1]<y}
}
function lamp(a,b,u,v){
 return mask(a,b,[[u-7,v-53],[u,v-59],[u+7,v-53],[u+3,v-42],[u+2,v-9],
  [u+4,v-7],[u+4,v],[u-4,v],[u-4,v-7],[u-2,v-9],[u-3,v-42]])
}
export const foreground=[
 mask(-112,-47,harbour.outline),
 lamp(-94,60,594,538),lamp(84,60,988,748),lamp(101,-76,1317,608),lamp(197,-73,1527,723),
 lamp(-33,96,651,651),lamp(-171,151,223,551),lamp(-32,246,320,827),lamp(199,64,1228,881),
 mask(-170,72,[[370,490],[384,469],[282,384],[279,372],[399,448],[409,466],[417,483],[417,501],[387,510],[369,501]]),
 mask(-27,180,[[465,780],[471,759],[426,704],[432,698],[474,728],[470,666],[483,650],[493,745],[505,762],[497,786],[471,790]]),
 mask(155,0,[[1186,834],[1199,811],[1180,804],[1202,692],[1216,682],[1215,789],[1294,747],[1303,756],[1228,825],[1235,846],[1209,856],[1188,847]]),
 mask(-172,118,[[248,510],[268,498],[282,503],[299,496],[318,505],[318,546],[287,564],[248,544]]),
 mask(-138,33,[[528,485],[549,474],[549,459],[567,450],[586,457],[590,472],[577,490],[558,488],[549,497],[546,490]]),
 mask(99,-19,[[1168,689],[1190,678],[1191,660],[1207,651],[1226,660],[1232,680],[1217,697],[1196,694],[1189,702],[1186,695]]),
 mask(30,35,[[888,629],[904,621],[922,629],[937,621],[954,629],[954,667],[921,684],[888,667]]),
 mask(58,31,[[958,685],[968,677],[980,678],[992,675],[1008,683],[1015,693],[1012,713],[1000,722],[973,715],[958,705]]),
 mask(-49,34,[[723,542],[741,532],[756,540],[756,551],[772,560],[772,580],[757,587],[723,569]]),
 mask(-94,32,[[622,495],[638,487],[651,494],[665,488],[705,508],[705,540],[673,559],[622,534]]),
 mask(-197,-1,[[445,359],[494,335],[610,397],[609,417],[564,440],[445,376]]),
 mask(-198,-64,[[560,280],[598,263],[664,282],[713,300],[698,336],[661,371],[560,319]]),
 mask(116,10,[[1124,712],[1140,704],[1155,710],[1173,702],[1215,724],[1215,763],[1181,783],[1124,753]]),
 mask(121,-82,[[1255,669],[1296,643],[1334,650],[1334,638],[1352,630],[1472,692],[1468,722],[1395,757],[1344,731],[1341,712],[1308,715],[1255,690]]),
 mask(-33,79,[[672,630],[696,621],[731,641],[730,666],[713,675],[672,654]]),
 mask(-35,111,[[560,655],[578,645],[597,654],[618,644],[656,664],[656,706],[618,728],[560,696]]),
 mask(-29,146,[[518,711],[533,702],[574,724],[572,745],[557,750],[519,729]]),
 mask(-37,225,[[324,792],[343,780],[362,787],[378,777],[393,786],[393,824],[360,842],[324,823]])
]
