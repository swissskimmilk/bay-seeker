// The hider deck, reworded. {a|b|c} is the small, medium or large game's value.
// [picture, color, name, what it does, cost to play it]
export const CURSES = [
  ["bird", "#ffd23f", "Bird Guide", "Film one bird without losing it from frame, up to {5|10|15} minutes. The seekers can't ask again until they film a bird for just as long.", "Film a bird"],
  ["bridge", "#9bdcff", "Bridge Troll", "The seekers have to be under a bridge when they ask their next question.", "Seekers at least {1|5|30} miles away"],
  ["cairn", "#8fd14f", "Cairn", "Stack rocks until they fall and count them. The seekers have to match your count before they ask again.", "Build a rock tower"],
  ["bowl", "#ffd9a0", "Distant Cuisine", "The seekers must get to a restaurant whose food comes from at least as far away as yours before they ask again.", "Be at the restaurant"],
  ["brain", "#b9a2ff", "Drained Brain", "Name three questions from three different categories. They are gone for the rest of the round.", "Discard your hand"],
  ["egg", "#ff9ac6", "Egg Partner", "The seekers must get an egg before they ask again, then keep it whole. If it cracks, you gain {30|45|60} minutes. Not in the endgame.", "Discard 2 cards"],
  ["tumble", "#9bdcff", "Endless Tumble", "The seekers must roll a die 100 feet and land a 5 or 6 before they ask again. If it hits somebody, you gain {10|20|30} minutes.", "Roll a die: a 5 or 6 wastes the curse"],
  ["feet", "#ff9f1c", "Gambler's Feet", "For {20|40|60} minutes the seekers roll a die, take that many steps, then roll again.", "Roll a die: an even number wastes the curse"],
  ["words", "#14b89a", "Hidden Hangman", "The seekers must beat you at hangman before they ask again or board transit. Five letters, seven misses, 10 minutes between tries. It ends 10 minutes after loss number {1|2|3}.", "Discard 2 cards"],
  ["advert", "#8a63f5", "Impressionable Consumer", "The seekers must buy, or go into, something they saw advertised before they ask again.", "Their next question is free"],
  ["door", "#9bdcff", "Jammed Door", "For {30 minutes|1 hour|3 hours}, every door into a building or vehicle takes a 7 or more on two dice. A failed door can be tried again after {5|10|15} minutes.", "Discard 2 cards"],
  ["maze", "#ff6b57", "Labyrinth", "Take up to {10|20|30} minutes to draw a maze that can be solved. The seekers solve it before they ask again.", "Draw the maze"],
  ["lemon", "#7cc7ff", "Lemon Phylactery", "Every seeker must wear a real lemon before they ask again. If one drops, you gain {30|45|60} minutes. Not in the endgame.", "Discard a powerup"],
  ["car", "#ffd23f", "Luxury Car", "Send a photo of a car. The seekers must photograph a pricier one before they ask again.", "Photo of a car"],
  ["suitcase", "#9bdcff", "Mediocre Travel Agent", "Send the seekers to a public place within {¼|¼|½} mile of them for {5|5|10} minutes. They send three photos and bring you a souvenir. If they lose it, you gain {30|45|60} minutes.", "The place is further from you than they are, and they aren't on transit"],
  ["chalice", "#8a63f5", "Overflowing Chalice", "Draw one extra card for each of the next three questions. You still keep the usual number.", "Discard a card"],
  ["ransom", "#3d7dff", "Ransom Note", "The seekers' next question must be cut out of printed paper, and be at least five words long.", "Make a note that says “ransom note”"],
  ["right", "#8fd14f", "Right Turn", "For {20|40|60} minutes the seekers can only turn right at street corners. They can turn back at a dead end.", "Discard a card"],
  ["spotty", "#d9deef", "Spotty Memory", "One question category is always off. The seekers roll for a new one after each question, for the rest of the round.", "Discard a time bonus"],
  ["tourist", "#14b89a", "Unguided Tourist", "Send a Street View picture of something built within 500 feet of the seekers. They must find it, without the internet, before they ask again or board transit.", "Seekers are outside"],
  ["explorer", "#ffd23f", "Urban Explorer", "No questions from transit or inside stations for the rest of the round.", "Discard 2 cards"],
  ["uturn", "#ffb3a6", "U-Turn", "The seekers get off at the next stop, as long as other transit leaves from it within {30|30|60} minutes.", "Their next stop is further from you"],
  ["water", "#ffd9a0", "Water Weight", "The seekers must pick up 2 liters of liquid each before they ask again, and carry it from then on. If they leave it, you gain {30|30|60} minutes.", "Seekers within 1,000 feet of a body of water"],
  ["animal", "#8fd14f", "Zoologist", "Photograph a wild animal. The seekers must photograph one of the same kind (fish, bird, mammal, reptile, amphibian or bug) before they ask again.", "Photo of an animal"],
];
export const POWERUPS = [
  ["veto", "#3d7dff", "Veto", "Don't answer the question. It still counts as asked, and you draw no cards for it."],
  ["randomize", "#ff6b57", "Randomize", "The question is swapped for a random unasked one from its category. You answer that one."],
  ["swap1", "#14b89a", "Discard 1, draw 2", "Trade one card for two new ones."],
  ["swap2", "#8a63f5", "Discard 2, draw 3", "Trade two cards for three new ones."],
  ["expand", "#ff9ac6", "Draw 1, hold 1 more", "Draw a card, and hold one more than usual for the rest of the round."],
  ["duplicate", "#ffd23f", "Duplicate", "Counts as a copy of another card in your hand. Keep it to the end and it can double a time bonus."],
  ["move", "#ff9f1c", "Move", "Discard your hand, tell the seekers your station, and take {10|20|60} minutes to reach a new one. They wait and your clock stops. Not in the endgame."],
];
export const BONUSES = [[2, 3, 5], [4, 6, 10], [6, 9, 15], [8, 12, 20], [12, 18, 30]];
export const forSize = (text, size) => text.replace(/\{([^}]+)\}/g, (_, v) => v.split("|")[["small", "medium", "large"].indexOf(size)]);
