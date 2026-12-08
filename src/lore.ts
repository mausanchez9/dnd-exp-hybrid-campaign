// Terminales de Shackleton Row (Erebus). Borradores: el juego solo muestra las entradas con approved: true (las aprueba el DM).
// Texto en inglés (interfaz del juego). Sin spoilers: nada del núcleo, distancias ni los Ecos; «el frente» y «el anillo» quedan sin explicar.
export interface LoreEntry { title: string; text: string; approved: boolean }
export interface LoreTerm { title: string; hack?: number; entries: LoreEntry[] }

export const LORE: Record<string, LoreTerm> = {
  dorm: { title: 'SHIFT LOG · DORMITORY B', entries: [
    { title: 'CY 212-041 · ROSTER', approved: false, text: 'Quota up eight percent. Showers cold again.\nSomebody took Hollis\'s boots. Give them back, he only has the one pair.' },
    { title: 'CY 212-077 · NEW EQUIPMENT', approved: false, text: 'Twelve maintenance units arrived on the freighter "to help with output".\nThey don\'t sleep. They don\'t eat. They count us at the door, every shift, in and out.' },
    { title: 'CY 212-103 · LEVEL 9', approved: false, text: 'Level 9 closed by order of the Concession Office.\nPetrov swears he heard the drills running down there after shutdown.\nNobody is scheduled on 9. Nobody.' },
    { title: 'CY 212-118 · NOTICE', approved: false, text: 'Evacuation lottery posted on the cantina board.\nFamilies first, then workers in alphabetical order.\nI\'m an S.' },
    { title: 'CY 212-130', approved: false, text: 'Last shuttle gone.\nThe units are still running shifts. This morning one of them flagged my bunk UNAUTHORIZED.\nI\'m staying anyway. Somebody has to keep the lights on.' },
  ] },
  cantina: { title: 'CANTINA · COMPLAINTS BOARD', entries: [
    { title: 'the soup', approved: false, text: 'Third week of "protein ration surprise".\nThe surprise is that it is still protein. — D.K.' },
    { title: 'RE: the soup', approved: false, text: 'Management notes your concern.\nQuota attainment unlocks dessert. — TEC CATERING' },
    { title: 'the jukebox', approved: false, text: 'Whoever keeps playing the old Earth songs on third shift: please stop.\nSome of us can\'t listen to those anymore.' },
    { title: 'the ring', approved: false, text: 'Anyone else up on third shift watching the ring in the sky?\nIt\'s brighter this month. My nan says don\'t look at it too long.\n— anon' },
    { title: 'PINNED BY MANAGEMENT', approved: false, text: 'REMINDER: THE FRONT DEPENDS ON SHACKLETON ROW.\nEvery tonne of volatiles is a ship that comes home.\nTHE QUOTA IS YOUR DUTY. — TEC' },
  ] },
  foreman: { title: "FOREMAN'S TERMINAL", hack: 13, entries: [
    { title: 'TO: CONCESSION OFFICE · QUOTA', approved: false, text: 'You tripled the quota. I told you the crews can\'t do triple on 9 with half the drills down.\nYou sent drones instead of drills.\n— Foreman Ilse Varn' },
    { title: 'FROM: CONCESSION OFFICE · LEVEL 9', approved: false, text: 'Level 9 output exceeds projections.\nDo not investigate the anomaly. Seal access to non-automated personnel.\nThe front thanks you.' },
    { title: 'PERSONAL · NOT SENT', approved: false, text: 'Hollis came up from 9 on his own. Wouldn\'t say what he saw.\nHe just keeps asking me what time it is.\nI tell him. He says that can\'t be right.' },
    { title: 'FROM: CONCESSION OFFICE · WITHDRAWAL', approved: false, text: 'Human personnel are to be withdrawn from Shackleton Row.\nAutomated production continues under protocol.\nUnits will treat remaining personnel as unauthorized. Effective immediately.' },
    { title: 'PERSONAL · FOR WHOEVER', approved: false, text: 'If you\'re reading this, you\'re not TEC.\nTake what\'s in the safe. The units won\'t stop. They don\'t know how.\nStay out of 9.' },
  ] },
  mine: { title: 'DRILL TELEMETRY · SHAFT 2', entries: [
    { title: 'OUTPUT · WEEK 31', approved: false, text: 'Levels 1-8: 412 t volatiles. Level 9: 0 t (sealed).\nUnit uptime 99.7%. Human uptime 61%. Efficiency notice issued.' },
    { title: 'OUTPUT · WEEK 34', approved: false, text: 'Levels 1-8: 380 t. Level 9: 96 t.\nNOTE: no units or personnel assigned to level 9.\nNOTE: output logged anyway.' },
    { title: 'SENSOR FAULT', approved: false, text: 'Depth clock on level 9 reports a different time than the surface clock.\nDifference grows by four seconds every shift.\nTicket closed by Concession Office: "do not investigate".' },
    { title: 'RIG 01 · DIRECTIVE', approved: false, text: 'DRILL RIG 01 reassigned to depot security.\nTreat all non-company bodies as debris.' },
  ] },
  observatory: { title: "ASTRONOMER'S LOG · R. HALE", entries: [
    { title: 'CY 211-300', approved: false, text: 'The company wants weather for the shuttles and nothing else.\nI point the big glass up anyway, on my own time. Nobody checks.' },
    { title: 'CY 212-020', approved: false, text: 'Ran our star against the old catalog again. No match.\nEither the catalog is corrupted or we are not where the company says we are.\nI filed a ticket. They closed it.' },
    { title: 'CY 212-095', approved: false, text: 'The thing in the sky is brighter.\nNot a star. Not a nebula. A ring, with nothing in the middle.\nThe children call it the eye. I wish they wouldn\'t.' },
    { title: 'CY 212-121', approved: false, text: 'Optics drifting out of alignment. Parts requisitioned, never arrived.\nIf someone fixes her after I\'m gone: the charts are in the table. Take them.\nAnd don\'t stare at the ring for too long.' },
  ] },
  clinic: { title: 'NURSERY LOG', entries: [
    { title: 'ATTENDANCE', approved: false, text: 'Fourteen children present. Ama has a cough.\nLittle Teo drew the ring again. It\'s all he draws now.' },
    { title: 'HEALTH NOTE', approved: false, text: 'Three of them woke up crying last night. Same dream:\n"somebody counting in the dark."\nProbably the drones at the door. I\'ve asked them to count quieter.' },
    { title: 'EVACUATION', approved: false, text: 'Families leave on shuttle two. Weight limits: the toys stay.\nI told the kids we\'d come back for them.' },
    { title: 'FINAL', approved: false, text: 'Shuttle two left at 0400. All fourteen aboard.\nI\'m staying with Dr. Moss for the ones in the medbay.\nThe toy box is for whoever finds it.' },
  ] },
};
