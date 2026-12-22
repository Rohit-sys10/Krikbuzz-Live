/**
 * STATIC DEMONSTRATION DATA — NOT LIVE MATCH DATA.
 *
 * Everything in this file powers the dashboard's visual previews for the
 * foundation phase. No simulator, WebSocket feed, AI service or chat backend
 * is connected yet. Replace these fixtures with API/WebSocket data when the
 * corresponding modules are implemented.
 */

export const demoMatch = {
  isStaticPreview: true,
  publicId: 'demo',
  label: 'Demo Match',
  format: 'T20',
  oversPerInnings: 20,
  venue: 'Krikbuzz Arena',
  statusLabel: 'Live preview',
  cycle: 1,
  latestSequence: 99,

  innings: {
    number: 2,
    label: '2nd Innings',
  },

  battingTeam: {
    id: 'cts',
    name: 'Coastal Titans',
    shortName: 'CTS',
    accent: 'primary',
  },
  bowlingTeam: {
    id: 'hls',
    name: 'Highland Strikers',
    shortName: 'HLS',
    accent: 'warning',
  },

  score: {
    runs: 148,
    wickets: 4,
    overs: '16.3',
    legalBalls: 99,
    runRate: '8.97',
  },

  target: 172,
  chase: {
    runsNeeded: 24,
    ballsRemaining: 21,
    requiredRunRate: '6.86',
    equation: 'Need 24 runs from 21 balls',
  },

  firstInnings: {
    teamName: 'Highland Strikers',
    shortName: 'HLS',
    runs: 171,
    wickets: 6,
    overs: '20.0',
    topScorers: [
      { name: 'T. Hale', runs: 63, balls: 44 },
      { name: 'M. Okafor', runs: 41, balls: 29 },
    ],
    bestBowling: [{ name: 'D. Alvarez', overs: '4.0', runs: 28, wickets: 2 }],
  },

  batters: [
    {
      id: 'p1',
      name: 'A. Rathore',
      runs: 56,
      balls: 39,
      fours: 5,
      sixes: 2,
      strikeRate: '143.59',
      onStrike: true,
    },
    {
      id: 'p2',
      name: 'K. Menon',
      runs: 34,
      balls: 20,
      fours: 3,
      sixes: 1,
      strikeRate: '170.00',
      onStrike: false,
    },
  ],

  bowler: {
    id: 'p9',
    name: 'L. Frost',
    overs: '3.3',
    maidens: 0,
    runs: 28,
    wickets: 1,
    economy: '8.00',
  },

  previousBowler: {
    name: 'T. Okafor',
    overs: '4.0',
    maidens: 0,
    runs: 34,
    wickets: 2,
  },

  currentOver: {
    number: 17,
    bowler: 'L. Frost',
    deliveries: [
      { value: '1', runs: 1, label: '1 run' },
      { value: '4', runs: 4, label: 'Four' },
      { value: '0', runs: 0, label: 'Dot ball' },
    ],
    ballsRemaining: 3,
  },

  /*
   * Most recent deliveries first. Sequence 99 is the latest legal ball
   * (over 17.3). seq 99 is left with commentaryStatus "pending" to show the
   * asynchronous AI commentary state.
   */
  recentBalls: [
    {
      sequence: 99,
      over: 17,
      delivery: 3,
      overLabel: '17.3',
      outcome: '0',
      runs: 0,
      extras: 0,
      wicket: null,
      batter: 'A. Rathore',
      bowler: 'L. Frost',
      text: 'Defended back down the pitch. Frost keeps it tight on off stump.',
      commentary: '',
      commentaryStatus: 'pending',
    },
    {
      sequence: 98,
      over: 17,
      delivery: 2,
      overLabel: '17.2',
      outcome: '4',
      runs: 4,
      extras: 0,
      wicket: null,
      batter: 'K. Menon',
      bowler: 'L. Frost',
      text: 'FOUR! Menon makes room and carves it over backward point.',
      commentary: 'Sample AI line: Menon manufactures the gap behind square and the ball races away before the sweeper can move.',
      commentaryStatus: 'ready',
    },
    {
      sequence: 97,
      over: 17,
      delivery: 1,
      overLabel: '17.1',
      outcome: '1',
      runs: 1,
      extras: 0,
      wicket: null,
      batter: 'A. Rathore',
      bowler: 'L. Frost',
      text: 'Worked off the pads to deep midwicket for a single.',
      commentary: 'Sample AI line: Rathore keeps the strike rotating with a controlled clip into the leg side.',
      commentaryStatus: 'ready',
    },
    {
      sequence: 96,
      over: 16,
      delivery: 6,
      overLabel: '16.6',
      outcome: '6',
      runs: 6,
      extras: 0,
      wicket: null,
      batter: 'A. Rathore',
      bowler: 'T. Okafor',
      text: 'SIX! Rathore clears the front leg and launches it over long-on.',
      commentary: 'Sample AI line: That is the release shot Titans needed — clean contact, high hands, and the ball disappears into the stands.',
      commentaryStatus: 'ready',
    },
    {
      sequence: 95,
      over: 16,
      delivery: 5,
      overLabel: '16.5',
      outcome: '0',
      runs: 0,
      extras: 0,
      wicket: null,
      batter: 'A. Rathore',
      bowler: 'T. Okafor',
      text: 'Slower ball on a length, pushed back to the bowler.',
      commentary: 'Sample AI line: Okafor takes pace off and Rathore has to wait, checking the drive.',
      commentaryStatus: 'ready',
    },
    {
      sequence: 94,
      over: 16,
      delivery: 4,
      overLabel: '16.4',
      outcome: 'W',
      runs: 0,
      extras: 0,
      wicket: { type: 'bowled', batter: 'B. Shah', scored: '12 (9)' },
      batter: 'B. Shah',
      bowler: 'T. Okafor',
      text: 'WICKET! B. Shah b T. Okafor 12 (9). A straight one sneaks through the gate.',
      commentary: 'Sample AI line: Okafor holds his length and Shah plays around a ball that skids on. The stumps are shattered.',
      commentaryStatus: 'ready',
    },
    {
      sequence: 93,
      over: 16,
      delivery: 3,
      overLabel: '16.3',
      outcome: '1',
      runs: 1,
      extras: 0,
      wicket: null,
      batter: 'B. Shah',
      bowler: 'T. Okafor',
      text: 'Punched to long-off for one.',
      commentary: 'Sample AI line: Shah finds the sweeper with a checked drive and takes the single on offer.',
      commentaryStatus: 'ready',
    },
  ],

  scoring: {
    correct: 10,
    adjacent: 3,
    incorrect: 0,
    buckets: [
      { id: '0-5', label: '0-5 runs', hint: 'Quiet over' },
      { id: '6-10', label: '6-10 runs', hint: 'Steady scoring' },
      { id: '11+', label: '11+ runs', hint: 'Big over' },
    ],
  },

  prediction: {
    overNumber: 18,
    bowler: 'L. Frost',
    status: 'Open',
    note: 'Predictions lock when the previous over is completed.',
  },

  leaderboard: [
    { rank: 1, name: 'SixerSara', points: 86 },
    { rank: 2, name: 'CoverDriveRaj', points: 78 },
    { rank: 3, name: 'GullyGuru', points: 71 },
    { rank: 4, name: 'You', username: 'Fan account', points: 68, isCurrentUser: true },
    { rank: 5, name: 'YorkedYash', points: 64 },
  ],

  chatPreview: [
    {
      id: 'c1',
      name: 'Priya_28',
      text: 'What an over! That Rathore six is still travelling.',
    },
    {
      id: 'c2',
      name: 'arjun_cricket',
      text: 'Titans need 24 off 21. Keep Rathore on strike and this is done.',
    },
    {
      id: 'c3',
      name: 'modbot_preview',
      text: 'Sample moderation notice: fan messages are checked for abuse in a later module.',
      system: true,
    },
  ],

  askPreview: {
    suggestions: [
      'Who is batting right now?',
      'How many runs do the Titans need?',
      'Who bowled the 16th over?',
    ],
    verified: {
      question: 'How many runs do the Titans need?',
      answer:
        'Coastal Titans need 24 runs from 21 balls to beat Highland Strikers. A. Rathore (56*) and K. Menon (34*) are at the crease, with L. Frost bowling.',
      source: 'Sample answer based on the static preview match state',
    },
    unsupported: {
      question: 'What will the weather be in the second innings?',
      answer:
        'That information is not available in the match data. This question needs a source outside the scorecard.',
      source: 'Unsupported-data example',
    },
  },

  playerStats: {
    batting: [
      { name: 'A. Rathore', runs: 56, balls: 39, fours: 5, sixes: 2, strikeRate: '143.59', status: 'not out' },
      { name: 'K. Menon', runs: 34, balls: 20, fours: 3, sixes: 1, strikeRate: '170.00', status: 'not out' },
      { name: 'B. Shah', runs: 12, balls: 9, fours: 2, sixes: 0, strikeRate: '133.33', status: 'b T. Okafor' },
      { name: 'D. Alvarez', runs: 18, balls: 14, fours: 1, sixes: 1, strikeRate: '128.57', status: 'c & b L. Frost' },
      { name: 'S. Nair', runs: 15, balls: 12, fours: 2, sixes: 0, strikeRate: '125.00', status: 'b M. Okafor' },
      { name: 'R. Iyer', runs: 0, balls: 2, fours: 0, sixes: 0, strikeRate: '0.00', status: 'lbw b T. Okafor' },
    ],
    extras: { total: 13, breakdown: 'b 2, lb 4, w 6, nb 1' },
    bowling: [
      { name: 'L. Frost', overs: '3.3', maidens: 0, runs: 28, wickets: 1, economy: '8.00' },
      { name: 'T. Okafor', overs: '4.0', maidens: 0, runs: 34, wickets: 2, economy: '8.50' },
      { name: 'M. Okafor', overs: '4.0', maidens: 0, runs: 31, wickets: 1, economy: '7.75' },
      { name: 'J. Mercer', overs: '4.0', maidens: 0, runs: 36, wickets: 0, economy: '9.00' },
      { name: 'K. Byrne', overs: '1.0', maidens: 0, runs: 13, wickets: 0, economy: '13.00' },
    ],
    fallOfWickets: [
      '1-32 (S. Nair, 3.4)',
      '2-45 (R. Iyer, 5.1)',
      '3-71 (D. Alvarez, 8.2)',
      '4-104 (B. Shah, 16.4)',
    ],
  },
}
