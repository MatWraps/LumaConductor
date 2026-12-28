export const profiles = {
  "Main Stage": {
    preset:["Lagoon",88,4,[0,18,67,25,54,89,84,19]],
    colors:["Deep space","Lagoon","Polar lights","Blacklight","Solar flare","Supernova"],
    description:"Give the melody a soloist, let other props answer and bring the house together for big arrivals.",
    pace:1, quiet:[67,5,18], peak:[84,89,54,0], trees:[16,18,25,79,76,19],
    hits:[18,54,80], panels:[61,58], props:[47,48], bursts:[104,108,110]
  },
  "Christmas Eve": {
    preset:["Royal gold",62,8,[120,113,115,114]],
    colors:["Royal gold","Holly","First snow","Cranberry gold","Candy cane","Cherry frost"],
    description:"Warm gold, holly and snow. Steady candlelight with slow tree changes. Only manually selected sound accents are used in Director.",
    pace:.65, quiet:[120,115,120], peak:[114,113,120,115], trees:[113,116,114,115,113,116], hits:[52,94,96], panels:[94,11], props:[43,44], bursts:[1,54,89]
  },
  "Candy Cane Swing": {
    preset:["Candy cane",78,2,[17,0,57,8,66,54]],
    colors:["Holly","Candy cane","First snow","Cherry frost","Cranberry gold","Royal gold"],
    description:"Red and green chases, peppermint spirals, bouncing bells and gift wrap.",
    pace:1.05, quiet:[9,0,1], peak:[57,17,54,66], trees:[118,17,81,83,80,96], hits:[17,97,94], panels:[93,94], props:[47,44], bursts:[91,89,54]
  },
  "Midnight Snow": {
    preset:["First snow",54,4,[9,5,1,67,45,89]],
    colors:["Polar lights","First snow","Monochrome","Aurora","Lagoon","First snow"],
    description:"Silver and ice blue. Drifting snow, lace, crystal blooms and soft waves.",
    pace:.74, quiet:[9,5,67], peak:[89,1,45,54], trees:[115,114,116,79,83,80], hits:[18,43,1], panels:[9,40], props:[42,45], bursts:[89,84,112]
  },
  "Christmas Rock": {
    preset:["Cranberry gold",84,2,[8,54,62,0,56,89,52,10]],
    colors:["Royal gold","Holly","First snow","Cherry frost","Cranberry gold","Candy cane"],
    description:"For guitars and strong drums. Red and gold sweeps, bright star accents and big chorus bursts.",
    pace:1.04, quiet:[67,1,0], peak:[54,10,62,89], trees:[26,80,96,25,17,76], hits:[62,52,96], panels:[11,60], props:[47,48], bursts:[10,54,84]
  },
  "Pop": {
    preset:["Supernova",76,4,[0,5,57,54,7,89,50,46]],
    colors:["Lagoon","Blush and sage","Rose gold","Blacklight","Supernova","Cotton candy"],
    description:"Bright ribbons, swinging chases and colorful waves that open up on the chorus.",
    pace:.95, quiet:[117,67,0], peak:[89,54,7,57], trees:[25,80,18,76,24,16], hits:[52,57,46], panels:[34,59], props:[46,47], bursts:[119,54,84]
  },
  "Rock": {
    preset:["Solar flare",85,2,[69,8,62,56,54,10,28,90]],
    colors:["Monochrome","Solar flare","Deep space","Royal gold","Cranberry gold","Supernova"],
    description:"Stage lighting, bass punches and sharp sweeps for guitar riffs and big drum hits.",
    pace:1.08, quiet:[67,69,61], peak:[10,54,90,62], trees:[26,31,22,25,76,19], hits:[62,26,52], panels:[61,60], props:[47,48], bursts:[10,105,54]
  },
  "Trance Circuit": {
    preset:["Acid wash",92,2,[61,103,88,62,108,91,105,104]],
    colors:["Deep space","Blacklight","Lagoon","Aurora","Supernova","Acid wash"],
    description:"Neon synth solos, laser fans, spectral rings and wide drop impacts.",
    pace:1.12, quiet:[61,4,34], peak:[105,104,88,108], trees:[22,16,76,19,25,31], hits:[62,26,53], panels:[61,63], props:[48,49], bursts:[104,105,109]
  },
  "Signal Break": {
    preset:["Blacklight",86,2,[68,36,55,91,56,31,64,110]],
    colors:["Monochrome","Blacklight","Deep space","Lagoon","Acid wash","Supernova"],
    description:"Digital checkerboards, zipper cuts, radar and fractured geometric pulses.",
    pace:1.2, quiet:[68,37,35], peak:[110,91,56,36], trees:[31,26,77,22,76,20], hits:[36,31,35], panels:[37,36], props:[47,49], bursts:[110,108,111]
  }
};
// Keep stored keys stable across projects, style libraries and individual scene overrides.
export const holiday = ["Christmas Eve","Classic","Modern Christmas","Candy Cane Swing","Christmas Rock","Midnight Snow","Snow Globe","Winter","Glacier"];
export const club = ["Main Stage","Disco","Trance Circuit","Signal Break","Rave","Laser show","Synthwave","Afterburn"];
export const categories = {
  Christmas: holiday,
  "Pop & Rock": ["Pop","Rock","Studio"],
  "Dance & Party": club,
  "Stage & Cinema": ["Orchestral","Broadway","Noir","Cosmic","Deep orbit"],
  Celebrations: ["Garden party","Carnival"]
};
const labels = {
  "Christmas Eve":"Slow & Gentle", Classic:"Traditional", "Modern Christmas":"Modern Pop",
  "Candy Cane Swing":"Upbeat Swing", "Midnight Snow":"Soft Snowfall", Winter:"Quiet Winter",
  Glacier:"Ice Blue", "Trance Circuit":"High Energy", "Signal Break":"Digital Glitch",
  Rave:"Dance Party", Afterburn:"Fire & Sparks", Studio:"Music Visualizer",
  "Deep orbit":"Deep Space", Noir:"Black & White", Cosmic:"Starry Night"
};
export const profileLabel = key => labels[key] ?? key;
export const categoryOf = key => Object.keys(categories).find(c=>categories[c].includes(key));
export const descriptions = {
  "Modern Christmas":"For pop covers and remixes. Christmas colors, playful tree patterns and bright chorus changes.",
  Classic:"Traditional carols with warm gold, red and green, gentle snow and long phrases.",
  Winter:"Quiet winter songs with soft whites, cool blues and slow transitions.",
  Glacier:"Cool blue sweeps and icy sparkle for instrumental arrangements.",
  "Snow Globe":"Layered snow and spinning snowflakes for a playful winter scene."
};
