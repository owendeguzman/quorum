/**
 * The demo office: one floor, twelve rooms named after countries (big countries for big rooms, small
 * countries for the phone booths), and forty people in five teams.
 */

export type Equipment = "Screen" | "Video" | "Whiteboard";
export const EQUIPMENT: Equipment[] = ["Screen", "Video", "Whiteboard"];

export interface Room {
  id: string;
  name: string;
  capacity: number;
  equipment: Equipment[];
  /** Position and size on the floor plan, in plan units (the plan is 860 x 520). */
  plan: { x: number; y: number; w: number; h: number };
}

const makeRoom = (
  name: string,
  capacity: number,
  equipment: Equipment[],
  x: number,
  y: number,
  width: number,
  height: number,
): Room => ({
  id: name.toLowerCase(),
  name,
  capacity,
  equipment,
  plan: { x, y, w: width, h: height },
});

export const ROOMS: Room[] = [
  makeRoom("Canada", 14, ["Screen", "Video", "Whiteboard"], 20, 20, 240, 150),
  makeRoom("Brazil", 8, ["Screen", "Video"], 280, 20, 170, 150),
  makeRoom("India", 6, ["Screen", "Video"], 470, 20, 150, 150),
  makeRoom("Kenya", 6, ["Screen", "Whiteboard"], 640, 20, 200, 150),
  makeRoom("Chile", 4, ["Screen"], 20, 270, 130, 120),
  makeRoom("Japan", 4, ["Screen", "Whiteboard"], 170, 270, 130, 120),
  makeRoom("Norway", 4, ["Screen"], 320, 270, 130, 120),
  makeRoom("Malta", 2, ["Video"], 20, 410, 80, 90),
  makeRoom("Fiji", 2, ["Screen"], 110, 410, 80, 90),
  makeRoom("Cyprus", 2, ["Video"], 200, 410, 80, 90),
  makeRoom("Tonga", 2, ["Video"], 290, 410, 80, 90),
  makeRoom("Monaco", 2, ["Screen", "Video"], 380, 410, 80, 90),
];

export const roomById = (id: string) => ROOMS.find((room) => room.id === id);

export const TEAMS = ["Product", "Engineering", "Sales", "Customer Success", "Operations"] as const;
export type Team = (typeof TEAMS)[number];

export interface Person {
  id: string;
  name: string;
  team: Team;
}

const NAMES: Record<Team, string[]> = {
  Product: [
    "Maja Holm",
    "Lars Mikkelsen",
    "Sofie Nygaard",
    "Ahmed Rahimi",
    "Ida Krogh",
    "Jonas Dahl",
    "Nora Vang",
    "Emil Sand",
  ],
  Engineering: [
    "Mikkel Juhl",
    "Priya Nair",
    "Anders Lund",
    "Freja Bech",
    "Oliver Brandt",
    "Yusuf Demir",
    "Clara Holt",
    "Rasmus Friis",
  ],
  Sales: [
    "Camilla Riis",
    "Mathias Bruun",
    "Elena Rossi",
    "Kasper Vind",
    "Laura Skov",
    "Tobias Hald",
    "Sara Lind",
    "Victor Agger",
  ],
  "Customer Success": [
    "Julie Moos",
    "Daniel Kjær",
    "Amalie Thorn",
    "Hassan Ali",
    "Signe Berg",
    "Peter Ravn",
    "Mia Storm",
    "Frederik Lykke",
  ],
  Operations: [
    "Jonas Berg",
    "Hanne Toft",
    "Christian Bay",
    "Lea Dam",
    "Martin Holst",
    "Anna Fogh",
    "Niels Kirk",
    "Eva Lindqvist",
  ],
};

// A person's id is their name in lower case with hyphens, e.g. "maja-holm"
export const PEOPLE: Person[] = TEAMS.flatMap((team) =>
  NAMES[team].map((name) => ({ id: name.toLowerCase().replace(/[^a-z]+/g, "-"), name, team })),
);

export const personById = (id: string) => PEOPLE.find((person) => person.id === id);

/** Who you are in the demo: Maja, a product team lead. */
export const YOU = PEOPLE[0];
