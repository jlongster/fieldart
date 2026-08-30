export const HUE_STEPS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const
export type HueStep = (typeof HUE_STEPS)[number]
