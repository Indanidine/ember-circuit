// Ember Circuit — tuning, colours and track layout constants.
// One clear job: every number the game balances lives here, nowhere else.

export const VIEW_W = 1280;
export const VIEW_H = 800;

export const RACE_LAPS = 3;
export const FIELD_SIZE = 4;

// Car physics, in world units (1 unit ~ 1 metre) and seconds.
export const CAR = {
  length: 34,
  width: 18,
  accel: 58,          // units/s^2 at full throttle
  brake: 88,
  drag: 0.17,         // quadratic drag coefficient (equilibrium ≈ top speed)
  grip: 3.4,          // lateral grip, how hard the car can turn
  turnRate: 2.55,     // rad/s at full lock, scaled down at very high speed
  topSpeed: 78,       // units/s (~242 km/h on the dial)
  offTrackGrip: 0.45, // grip multiplier on grass
  offTrackDrag: 1.6,  // extra drag on grass
  wallBounce: 0.35,   // speed kept after a wall scrape
};

// How hard a car may corner: the lateral-acceleration budget that sets the
// racing line's target speed from the track's curvature.
export const CORNER_LAT_ACCEL = 14;

export const KMH_PER_UNIT = 3.1; // dial conversion: 78 u/s reads ~242 km/h

// The circuit: a closed loop of control points (world units, y down).
// Main straight along the bottom, a hairpin at the west end, fast sweepers
// east, then a tight chicane before the run back to the line. Point 0 sits
// mid-straight, so the start line and the grid are on flat, fast road.
// The whole loop is ~5,400 units, about 90 seconds a lap at race pace.
export const TRACK_POINTS = [
  [450, 780], [750, 780], [1025, 770], [1240, 710],
  [1360, 590], [1390, 450], [1310, 320], [1150, 240], [950, 210],
  [780, 235], [660, 320], [590, 440], [620, 560], [540, 650],
  [380, 690], [240, 640], [165, 540], [150, 410], [210, 280],
  [380, 190], [590, 165], [750, 180], [880, 260], [910, 380],
  [850, 490], [690, 530], [540, 500], [410, 450], [280, 430],
  [170, 470], [110, 580], [115, 700], [150, 780],
];
export const TRACK_HALF_WIDTH = 62;   // asphalt half width
export const TRACK_SHOULDER = 26;     // runoff strip beyond the asphalt
export const TRACK_SAMPLE_STEP = 8;    // units between centreline samples

// Rivals: each one a different silhouette colour and driving style.
export const DRIVERS = [
  { name: 'YOU',   color: '#ffcf3f', dark: '#c79a12', skill: 1.0,  aggression: 0.5 },
  { name: 'MARA',  color: '#e5484d', dark: '#a92c30', skill: 0.97, aggression: 0.8 },
  { name: 'JUNO',  color: '#3fa7ff', dark: '#2273b8', skill: 0.94, aggression: 0.6 },
  { name: 'PIKE',  color: '#7ee081', dark: '#3f9e4d', skill: 0.90, aggression: 0.9 },
];

export const PALETTE = {
  grassA: '#3d7a3a',
  grassB: '#356b33',
  asphalt: '#3a3f46',
  asphaltEdge: '#2c3036',
  curbRed: '#d84040',
  curbWhite: '#f2f2f2',
  lineWhite: '#e8e8e8',
  lineYellow: '#ffd23f',
  sand: '#c9a86a',
  water: '#2f6f8f',
  tree: '#2c5c2a',
  treeDark: '#234a22',
  stand: '#8a7f70',
  standRoof: '#b8452f',
  hudBg: 'rgba(10, 14, 20, 0.72)',
  hudText: '#f5f7fa',
  hudDim: '#9fb0c3',
  accent: '#ffcf3f',
};

export const AUDIO = {
  engineBase: 52,   // Hz at standstill
  engineTop: 210,   // Hz at top speed
  beepHz: 880,
  goHz: 1320,
};
