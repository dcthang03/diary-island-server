// Distances are measured on the ground plane, from the foot anchor.
export const ARRIVAL_TOLERANCE=.18
export const CHARACTER_DIRECT_MOVE_RADIUS=12
export const ROAD_SHOULDER_MARGIN=.75
export const CORNER_CUT_MARGIN=1.5
export const pedestrian=Object.freeze({
 cell:.25,shoulder:ROAD_SHOULDER_MARGIN,corner:CORNER_CUT_MARGIN,
 clearance:.35,joinRadius:7,rounding:1.35,
 // obstruction, open grass, ribbon, verge, inside bend, quay
 costs:[Infinity,Infinity,1,1.14,1.08,1]
})
export const EPS=1e-8
// Pace belongs to one explicit order, never to the route length.
export function groundPace(distance){
 return distance<ARRIVAL_TOLERANCE?'idle':'walk'
}
