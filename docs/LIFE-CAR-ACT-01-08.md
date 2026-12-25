# CAR-ACT-01/02 · LIFE-06–08 (Arthur pilot)
Publish one CAR package per animation key (atlas.json + WebP pages) through the current CAR publishing workflow. The source must be the correct rig and character, published/shareable to members, car-atlas-v1, 16 directions, 0 defaultMovementSpeed. The following keys are exact lowercase names. Keep all clips (including props) aligned to the same feet/pivot and chair/bed model, no root displacement. Animated props are baked into frames, not independently rendered.
 
| Activity | Start (non-loop) | Loop | Variant / exit (non-loop) |
| --- | --- | --- | --- |
| Tea / coffee | sit_down, drink_start | drink_loop | drink_end, sit_up |
| Reading | sit_down, read_start | read_idle or read_loop | read_turn_page, read_end, sit_up |
| Lunch | sit_down, eat_start | eat_loop | eat_end, sit_up |
| Sleep | lie_down | sleep_loop | wake_up |
| Work | sit_down | sit_idle | sit_up |

Optional start/exit clips are skipped when absent; missing loop falls back to sit_idle for chair activities or idle. For reading use a book baked into all matching clip frames. Avoid assigning a chair in empty space. In ICC > NPC Life Management, add the interaction anchor after placing the real furniture; coordinates are in server world meters, direction 0–15. This pilot only supports outdoor walkable ground, not transitions into interiors. Existing default walking anchors remain intact. No new AI invocation or recurring DB write is needed. A published catalog update is fetched by the existing server CAR revision path/poll; old or disabled clips are invalidated, and all authorized users receive existing ActionRoom state. Owner takeover and conversation cancel life-only animation immediately. Do not publish a fabricated test sprite to live CAR.
