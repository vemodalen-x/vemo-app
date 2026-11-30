// Very dark scenes and diffuse bright scenes have different grading headroom.
export function conflictingLight(first: number, firstShadows: number, second: number, secondShadows: number) {
  const low = first <= second ? [first, firstShadows] : [second, secondShadows];
  const high = first <= second ? [second, secondShadows] : [first, firstShadows];
  return low[0] < .31 && low[1] > .49 && high[0] > .55 && high[1] < .28;
}
