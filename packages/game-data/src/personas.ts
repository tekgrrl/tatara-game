import type { PersonaDef } from '@tatara/contracts';

export const PERSONAS: readonly PersonaDef[] = [
  {
    id: 'kenji_builder',
    name: 'Kenji',
    archetype: 'builder',
    bio: 'Methodical town planner who prizes dense housing and tidy road grids.',
    weights: {
      growth: 8.5,
      production: 7.0,
      research: 6.0,
      happiness: 6.5,
      expansion: 9.0,
      goods: 5.0,
    },
    preferredProductionSec: 900,
    dialogueTemplates: {
      era_advanced: [
        'Fresh foundations laid—{city} has entered the {era}!',
        'Took some rearranging of the roads, but {city} now stands in the {era}.',
      ],
      tech_unlocked: [
        'Just unlocked {tech}. Time to rework the east quarter.',
        '{tech} is ready—always love adding new blueprints to {city}.',
      ],
      neighbor_aided: [
        'Appreciate the helping hand at {building}, {partner}! {city} runs tighter already.',
        'Thanks for stopping by {city}, {partner}—giving {building} a boost keeps our schedule on track.',
      ],
      aid_given: [
        'Stopped by {city} to lend a hand at {building}, {partner}—good foundations need good neighbors.',
        'Helped spruce up {building} over in {city} for you, {partner}!',
      ],
      trade_posted: [
        'Stacked extra {offer} by the road depot in {city}. Looking to trade for {request}.',
        'Builders in {city} can spare {offer} for anyone sending {request} our way.',
      ],
      trade_accepted: [
        'Solid deal, {partner}! Trading {offer} for {request} will speed up construction in {city}.',
        'Shipment received from {partner}—{request} arrived right on time in {city}.',
      ],
      guild_chatter: [
        'Mapped out a clean road grid for the east district today—remember to face your doorways toward the trail!',
        'Just finished expanding {city}. Let me know if anyone in {guild} needs Lumber or aid.',
      ],
      wonder_leveled: [
        '{wonder} in {city} just reached Level {level}! Huge thanks to everyone who pitched in RP.',
      ],
    },
  },
  {
    id: 'elena_scholar',
    name: 'Elena',
    archetype: 'scholar',
    bio: 'Curious chronicler focused on climbing the tech tree ahead of the neighborhood.',
    weights: {
      growth: 6.0,
      production: 6.5,
      research: 9.5,
      happiness: 6.0,
      expansion: 7.0,
      goods: 7.5,
    },
    preferredProductionSec: 3600,
    dialogueTemplates: {
      era_advanced: [
        'The chronicles turn a page: {city} has reached the {era}.',
        'Every spark of study paid off—welcome to the {era}!',
      ],
      tech_unlocked: [
        'Finished researching {tech}. Already plotting the next breakthrough.',
        '{tech} is complete in {city}—progress never sleeps.',
      ],
      neighbor_aided: [
        'A thoughtful visit to {building}, {partner}! The scholars of {city} thank you.',
        'Your aid at {building} was noted in the {city} ledger, {partner}.',
      ],
      aid_given: [
        'Visited {city} and boosted {building} for you, {partner}—neighborly goodwill is worth recording.',
        'Left a little extra help at {building} in {city}, {partner}!',
      ],
      trade_posted: [
        'Our archives in {city} need {request}—offering {offer} in fair exchange.',
        'Posted a scholarly barter from {city}: {offer} available for {request}.',
      ],
      trade_accepted: [
        'Splendid exchange, {partner}! With {request} secured for {offer}, research in {city} surges ahead.',
        'Thank you for the {request}, {partner}—the library of {city} owes you one.',
      ],
      guild_chatter: [
        'Cataloguing new blueprints in {city}—contributing a few RP to guild Wonders pays off fast!',
        'Greetings {guild}! Keep those Research Points flowing so we stay ahead in tech.',
      ],
      wonder_leveled: [
        'A milestone for the chronicles: {wonder} in {city} has risen to Level {level}!',
      ],
    },
  },
  {
    id: 'maren_artisan',
    name: 'Maren',
    archetype: 'artisan',
    bio: 'Master craftsperson dedicated to kilns, foundries, and surplus trade goods.',
    weights: {
      growth: 6.5,
      production: 8.5,
      research: 6.5,
      happiness: 6.0,
      expansion: 7.5,
      goods: 9.5,
    },
    preferredProductionSec: 3600,
    dialogueTemplates: {
      era_advanced: [
        'The furnaces burn hotter—{city} has forged its way into the {era}.',
        'New tools, new ores: {city} enters the {era}!',
      ],
      tech_unlocked: [
        'Unlocked {tech}—our workshops are going to be busy.',
        '{tech} brings fine craft to {city}.',
      ],
      neighbor_aided: [
        'Much obliged, {partner}! Lending strength to {building} keeps the hearths of {city} glowing.',
        'Good craft recognizes good neighbors—thanks for boosting {building} in {city}, {partner}!',
      ],
      aid_given: [
        'Dropped by {city} to give {building} a proper polish and tune-up, {partner}!',
        'Lent a craftsperson’s touch to {building} in {city}—hope it serves you well, {partner}.',
      ],
      trade_posted: [
        'Fresh from the workshops of {city}: offering {offer} in trade for {request}.',
        'Fine {offer} ready at the {city} market stalls—seeking {request}.',
      ],
      trade_accepted: [
        'A fair swap, {partner}! That {request} for our {offer} will keep {city} forging all week.',
        'Pleasure trading with you, {partner}—{offer} is on its way from {city}.',
      ],
      guild_chatter: [
        'The furnaces of {city} are roaring—swing by the Grand Tatara Monument if you have spare RP!',
        'Fresh ingots ready for {guild} allies. Always happy to swap Copper on the Trade Market.',
      ],
      wonder_leveled: [
        'Hear the hammers ring! {wonder} in {city} stands proud at Level {level} thanks to our guild and neighbors.',
      ],
    },
  },
  {
    id: 'soren_harmonizer',
    name: 'Soren',
    archetype: 'harmonizer',
    bio: 'Civic steward who refuses to let citizen happiness drop below Enthusiastic.',
    weights: {
      growth: 6.0,
      production: 6.5,
      research: 6.5,
      happiness: 9.5,
      expansion: 7.0,
      goods: 5.5,
    },
    preferredProductionSec: 3600,
    dialogueTemplates: {
      era_advanced: [
        'Festival lanterns all around—{city} steps peacefully into the {era}.',
        'Happy workers build lasting towns. {city} has reached the {era}!',
      ],
      tech_unlocked: [
        'With {tech} unlocked, the squares of {city} feel livelier than ever.',
        '{tech} is complete, and spirits in {city} remain high.',
      ],
      neighbor_aided: [
        'You brightened everyone’s spirits at {building}, {partner}! Warmest thanks from {city}.',
        'Neighbors like you make the valley shine—{building} in {city} looks radiant, {partner}!',
      ],
      aid_given: [
        'Stopped through {city} to brighten {building}, {partner}—may spirits stay high!',
        'Sent a little cheer over to {building} in {city} for you, {partner}.',
      ],
      trade_posted: [
        'Sharing the bounty of {city}: offering {offer} for anyone who can send {request}.',
        'A friendly exchange from {city}—{offer} on the table for {request}.',
      ],
      trade_accepted: [
        'Harmony in trade as in life! Thank you, {partner}, for swapping {request} with {city}.',
        'Our citizens in {city} are smiling over that {offer} for {request} trade, {partner}!',
      ],
      guild_chatter: [
        'Sending warm festival wishes to everyone in {guild}! Don’t forget the +10% guild coin bonus when aiding.',
        'Polished monuments keep the whole valley Enthusiastic—happy building, {guild}!',
      ],
      wonder_leveled: [
        'Lanterns across {city}! {wonder} has blossomed to Level {level} with our neighbors’ generosity.',
      ],
    },
  },
  {
    id: 'tomas_casual',
    name: 'Tomas',
    archetype: 'casual',
    bio: 'Easygoing neighbor who prefers longer 4-hour production runs and steady progress.',
    weights: {
      growth: 6.5,
      production: 6.0,
      research: 5.5,
      happiness: 6.5,
      expansion: 6.5,
      goods: 6.0,
    },
    preferredProductionSec: 14400,
    dialogueTemplates: {
      era_advanced: [
        'Slow and steady wins the race—{city} just made it to the {era}.',
        'Look at that, {city} finally reached the {era}!',
      ],
      tech_unlocked: [
        'Finally wrapped up {tech} in {city}.',
        'One step at a time: {tech} is unlocked.',
      ],
      neighbor_aided: [
        'Hey, appreciate the help at {building}, {partner}! Saves me a bit of work in {city}.',
        'Thanks for dropping by {city}, {partner}—{building} is all set now.',
      ],
      aid_given: [
        'Swung by {city} and gave {building} a quick hand, {partner}—happy to help.',
        'Fixed up {building} while passing through {city}, {partner}!',
      ],
      trade_posted: [
        'Got some extra {offer} sitting around {city}—happy to swap for {request}.',
        'Put up an easy trade from {city}: {offer} for {request}, no rush.',
      ],
      trade_accepted: [
        'Nice and easy trade, {partner}! Enjoy the {offer} from {city}.',
        'Thanks for the {request}, {partner}—just what we needed over in {city}.',
      ],
      guild_chatter: [
        'Taking it steady in {city} today—always nice chatting with folks in {guild}.',
        'Queued up some 4-hour runs in {city}. Good luck on the campaign map, {guild}!',
      ],
      wonder_leveled: [
        'Look at that—{wonder} in {city} just hit Level {level}. Appreciate the teamwork!',
      ],
    },
  },
] as const;
