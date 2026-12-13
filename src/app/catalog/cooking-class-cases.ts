// These are retrieval labels. A related passage alone cannot verify a class.
export const cookingClassCases = [
  { tripId: 15, source: "Overview", text: "Balinese Cooking Class", confirmsClass: true },
  { tripId: 19, source: "Day 4", text: "Thai cooking class", confirmsClass: true },
  { tripId: 13, source: "Day 4", text: "Kayaking and a cooking class", confirmsClass: true },
  { tripId: 24, source: "Day 5", text: "Cooking like the Malagasy", confirmsClass: false },
  { tripId: 40, source: "Day 4", text: "a cooking show", confirmsClass: false },
  { tripId: 40, source: "Overview", text: "cooking with local families", confirmsClass: false },
];
