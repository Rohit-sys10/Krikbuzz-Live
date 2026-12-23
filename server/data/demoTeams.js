const PLAYER_ROLES = {
  batter: 'batter',
  bowler: 'bowler',
  allRounder: 'all-rounder',
  wicketkeeper: 'wicketkeeper',
}

function createSquad(players) {
  return players.map(([id, name, role, bowlingStyle], index) => ({
    id,
    name,
    role,
    battingOrder: index + 1,
    bowlingStyle,
  }))
}

export const DEMO_TEAMS = [
  {
    id: 'aurora-falcons',
    name: 'Aurora Falcons',
    shortName: 'AUR',
    players: createSquad([
      ['af-ari-vale', 'Ari Vale', PLAYER_ROLES.batter, 'none'],
      ['af-mira-sol', 'Mira Sol', PLAYER_ROLES.batter, 'none'],
      ['af-tavi-rowan', 'Tavi Rowan', PLAYER_ROLES.batter, 'right-arm-medium'],
      ['af-niko-fern', 'Niko Fern', PLAYER_ROLES.allRounder, 'off-spin'],
      ['af-sana-reef', 'Sana Reef', PLAYER_ROLES.wicketkeeper, 'none'],
      ['af-ivo-hart', 'Ivo Hart', PLAYER_ROLES.allRounder, 'right-arm-fast'],
      ['af-lena-moss', 'Lena Moss', PLAYER_ROLES.batter, 'left-arm-orthodox'],
      ['af-oren-pike', 'Oren Pike', PLAYER_ROLES.bowler, 'leg-spin'],
      ['af-rhea-north', 'Rhea North', PLAYER_ROLES.bowler, 'left-arm-fast'],
      ['af-cato-brook', 'Cato Brook', PLAYER_ROLES.bowler, 'right-arm-fast'],
      ['af-esme-flint', 'Esme Flint', PLAYER_ROLES.bowler, 'left-arm-medium'],
    ]),
  },
  {
    id: 'cinder-waves',
    name: 'Cinder Waves',
    shortName: 'CND',
    players: createSquad([
      ['cw-juno-quill', 'Juno Quill', PLAYER_ROLES.batter, 'none'],
      ['cw-remy-coast', 'Remy Coast', PLAYER_ROLES.batter, 'none'],
      ['cw-asha-ember', 'Asha Ember', PLAYER_ROLES.allRounder, 'right-arm-medium'],
      ['cw-bram-alder', 'Bram Alder', PLAYER_ROLES.batter, 'off-spin'],
      ['cw-tessa-wren', 'Tessa Wren', PLAYER_ROLES.wicketkeeper, 'none'],
      ['cw-kian-drift', 'Kian Drift', PLAYER_ROLES.allRounder, 'left-arm-fast'],
      ['cw-vera-finch', 'Vera Finch', PLAYER_ROLES.batter, 'off-spin'],
      ['cw-sol-ibis', 'Sol Ibis', PLAYER_ROLES.bowler, 'leg-spin'],
      ['cw-dara-cloud', 'Dara Cloud', PLAYER_ROLES.bowler, 'left-arm-orthodox'],
      ['cw-eli-storm', 'Eli Storm', PLAYER_ROLES.bowler, 'right-arm-fast'],
      ['cw-nell-shore', 'Nell Shore', PLAYER_ROLES.bowler, 'left-arm-medium'],
    ]),
  },
]

