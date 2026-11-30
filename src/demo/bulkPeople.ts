/**
 * 100 generated demo profiles (50 women, 50 men) for checking list, search,
 * pagination and card layouts with realistic volume. Deterministic: the same
 * profiles are produced on every start. Demo only.
 */
import type { Person } from "./demoServer";

/** Small seeded PRNG (mulberry32) so the data is stable across restarts. */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FEMALE_NAMES = [
  "Bhumi",
  "Hiral",
  "Jinal",
  "Krupa",
  "Mansi",
  "Nidhi",
  "Priya",
  "Rinku",
  "Sejal",
  "Tejal",
  "Urvashi",
  "Varsha",
  "Yamini",
  "Zalak",
  "Asha",
  "Bhoomika",
  "Chetna",
  "Daxa",
  "Ekta",
  "Falguni",
  "Geeta",
  "Heena",
  "Ishita",
  "Jagruti",
  "Kajal",
  "Leena",
  "Minal",
  "Neha",
  "Pinal",
  "Rashmi",
  "Sonal",
  "Trupti",
  "Vaishali",
  "Archana",
  "Bhavna",
  "Darshana",
  "Foram",
  "Hemali",
  "Jyoti",
  "Kavita",
  "Manisha",
  "Nirali",
  "Palak",
  "Rupal",
  "Shilpa",
  "Taral",
  "Vidhi",
  "Aarti",
  "Dimple",
  "Komalben",
];
const MALE_NAMES = [
  "Ajay",
  "Bhavesh",
  "Chirag",
  "Dipak",
  "Gaurav",
  "Haresh",
  "Jayesh",
  "Kalpesh",
  "Mahesh",
  "Naresh",
  "Paresh",
  "Rakesh",
  "Sanjay",
  "Tushar",
  "Umesh",
  "Vipul",
  "Yogesh",
  "Ashok",
  "Bharat",
  "Dinesh",
  "Ghanshyam",
  "Hitesh",
  "Ketan",
  "Mukesh",
  "Nitin",
  "Pankaj",
  "Ramesh",
  "Sunil",
  "Vijay",
  "Alpesh",
  "Darshan",
  "Hasmukh",
  "Jitendra",
  "Kirit",
  "Manoj",
  "Nikunj",
  "Pravin",
  "Ronak",
  "Sagar",
  "Tarun",
  "Vimal",
  "Ankit",
  "Bhargav",
  "Dhaval",
  "Hemant",
  "Jignesh",
  "Kishan",
  "Mayur",
  "Parth",
  "Sandip",
];

// Patanwada towns first so most profiles come from the samaj's own area.
const CITIES: Array<[city: string, native: string]> = [
  ["Patan", "Patan"],
  ["Siddhpur", "Siddhpur"],
  ["Chanasma", "Chanasma"],
  ["Harij", "Harij"],
  ["Sami", "Sami"],
  ["Radhanpur", "Radhanpur"],
  ["Mehsana", "Unjha"],
  ["Unjha", "Unjha"],
  ["Visnagar", "Vadnagar"],
  ["Palanpur", "Deesa"],
  ["Ahmedabad", "Patan"],
  ["Ahmedabad", "Chanasma"],
  ["Gandhinagar", "Siddhpur"],
  ["Surat", "Harij"],
  ["Vadodara", "Patan"],
];

type Career = [
  edu: Person["edu"],
  eduDetails: string,
  profession: string,
  jobTitle: string,
  company: string,
  income: string,
];
const CAREERS: Career[] = [
  [
    "BACHELORS",
    "B.E. Computer",
    "ENGINEER",
    "Software Engineer",
    "Infosys",
    "INR_5_10L",
  ],
  [
    "BACHELORS",
    "B.Com",
    "PRIVATE_JOB",
    "Accountant",
    "Patan Nagarik Bank",
    "INR_3_5L",
  ],
  [
    "MASTERS",
    "M.Com",
    "GOVERNMENT_JOB",
    "Clerk",
    "Gujarat Government",
    "INR_3_5L",
  ],
  [
    "MASTERS",
    "M.Sc. Mathematics",
    "TEACHER",
    "Teacher",
    "Government High School",
    "INR_3_5L",
  ],
  [
    "DIPLOMA",
    "Diploma Mechanical",
    "PRIVATE_JOB",
    "Technician",
    "Maruti Suzuki",
    "INR_3_5L",
  ],
  [
    "BACHELORS",
    "B.Sc. Nursing",
    "GOVERNMENT_JOB",
    "Staff Nurse",
    "Dharpur Medical College",
    "INR_5_10L",
  ],
  [
    "PROFESSIONAL",
    "MBBS",
    "DOCTOR",
    "Medical Officer",
    "Civil Hospital",
    "INR_10_20L",
  ],
  [
    "PROFESSIONAL",
    "Chartered Accountant",
    "CHARTERED_ACCOUNTANT",
    "CA",
    "Own practice",
    "INR_10_20L",
  ],
  ["BACHELORS", "LL.B.", "LAWYER", "Advocate", "District Court", "INR_5_10L"],
  [
    "HSC",
    "12th Commerce",
    "BUSINESS",
    "Shop owner",
    "Family business",
    "INR_3_5L",
  ],
  ["SSC", "10th", "FARMING", "Farmer", "Own farm", "INR_0_3L"],
  [
    "BACHELORS",
    "B.A.",
    "GOVERNMENT_JOB",
    "Talati",
    "Gujarat Panchayat",
    "INR_3_5L",
  ],
  [
    "MASTERS",
    "MBA Marketing",
    "PRIVATE_JOB",
    "Sales Manager",
    "Amul",
    "INR_5_10L",
  ],
  [
    "DOCTORATE",
    "Ph.D. Gujarati",
    "TEACHER",
    "Assistant Professor",
    "HNGU Patan",
    "INR_10_20L",
  ],
  [
    "BACHELORS",
    "B.Pharm",
    "SELF_EMPLOYED",
    "Medical store owner",
    "Own store",
    "INR_5_10L",
  ],
  [
    "DIPLOMA",
    "ITI Electrician",
    "DEFENCE",
    "Jawan",
    "Indian Army",
    "INR_5_10L",
  ],
  ["MASTERS", "M.Sc. IT", "STUDENT", "Student", "—", "NOT_DISCLOSED"],
];

const HOBBIES = [
  "ગરબા",
  "ક્રિકેટ",
  "વાંચન",
  "સંગીત",
  "મુસાફરી",
  "રસોઈ",
  "ભજન",
  "રંગોળી",
  "ફોટોગ્રાફી",
  "યોગ",
];
const FAMILIES = [
  "સંયુક્ત અને સંસ્કારી પરિવાર, પાટણવાડા રોહિત સમાજમાં સક્રિય.",
  "નાનો અને પ્રેમાળ પરિવાર.",
  "મધ્યમવર્ગીય સંસ્કારી પરિવાર.",
  "સંયુક્ત ખેડૂત પરિવાર, ગામમાં પોતાનું ઘર.",
  "શિક્ષિત પરિવાર, માતા-પિતા બંને નોકરી કરે છે.",
];
const FATHERS = [
  "ખેતી",
  "વેપાર",
  "નિવૃત્ત શિક્ષક",
  "સરકારી નોકરી",
  "ખાનગી નોકરી",
  "નિવૃત્ત એસ.ટી. કર્મચારી",
];
const MOTHERS = ["ગૃહિણી", "ગૃહિણી", "શિક્ષિકા", "આંગણવાડી કાર્યકર", "સિલાઈ કામ"];
const SIBLINGS = [
  "1 મોટો ભાઈ (પરિણીત)",
  "1 નાની બહેન",
  "2 ભાઈ",
  "1 ભાઈ, 1 બહેન",
  "એકમાત્ર સંતાન",
  "2 બહેન (પરિણીત)",
];
const CREATED_BY = [
  "SELF",
  "SELF",
  "SELF",
  "PARENT",
  "PARENT",
  "SIBLING",
  "RELATIVE",
];
const GOLS: Person["gol"][] = [
  "PATANWADA_500",
  "PATANWADA_500",
  "PATANWADA_500",
  "PATANWADA_500",
  "GOL_27",
  "GOL_42",
  "GOL_100",
  "GOL_282",
];

// Existing stock portraits in ./photos, reused so most cards have a picture.
const FEMALE_PHOTOS = [
  "komal",
  "nisha",
  "pooja",
  "kinjal",
  "dhara",
  "mittal",
  "bhavika",
  "riddhi",
];
const MALE_PHOTOS = ["rajesh", "amit", "vishal", "hardik", "nilesh"];

export function bulkPeople(): Person[] {
  const r = rng(500);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const between = (lo: number, hi: number) =>
    lo + Math.floor(r() * (hi - lo + 1));
  const year = new Date().getFullYear();
  const out: Person[] = [];

  for (const gender of ["FEMALE", "MALE"] as const) {
    const names = gender === "FEMALE" ? FEMALE_NAMES : MALE_NAMES;
    names.forEach((first, i) => {
      const female = gender === "FEMALE";
      const age = female ? between(19, 33) : between(22, 36);
      const dob = `${year - age - 1}-${String(between(1, 12)).padStart(2, "0")}-${String(between(1, 28)).padStart(2, "0")}`;
      const [city, native] = pick(CITIES);
      let career = pick(CAREERS);
      if (career[2] === "DEFENCE" && female) career = CAREERS[0]!;
      const [edu, eduDetails, profession, jobTitle, company, income] = career;
      const h1 = pick(HOBBIES);
      const h2 = pick(HOBBIES.filter((h) => h !== h1));
      const roll = r();
      const maritalStatus =
        roll < 0.85 ? "NEVER_MARRIED" : roll < 0.95 ? "DIVORCED" : "WIDOWED";
      const about = female
        ? `હું ${city}માં રહું છું અને ${jobTitle === "Student" ? "અભ્યાસ કરું છું" : `${jobTitle} તરીકે કામ કરું છું`}. ${h1} અને ${h2} મારા શોખ છે. સંસ્કારી, સમજદાર અને પરિવારને મહત્વ આપતા જીવનસાથીની શોધમાં છું.`
        : `હું ${city}માં રહું છું અને ${jobTitle === "Student" ? "અભ્યાસ કરું છું" : `${jobTitle} તરીકે કામ કરું છું`}. ${h1} અને ${h2} નો શોખ છે. પ્રામાણિક અને મહેનતુ છું, પરિવારલક્ષી જીવનસાથી ઈચ્છું છું.`;
      const photoRoll = r();
      out.push({
        key: `${first.toLowerCase()}${String(i + 1).padStart(2, "0")}`,
        gol: pick(GOLS),
        name: `${first} Makwana`,
        gender,
        dob,
        heightCm: female ? between(150, 168) : between(163, 185),
        city,
        edu,
        eduDetails,
        profession,
        jobTitle,
        company,
        income,
        about,
        family: pick(FAMILIES),
        father: pick(FATHERS),
        mother: pick(MOTHERS),
        siblings: pick(SIBLINGS),
        native,
        maritalStatus,
        createdBy: pick(CREATED_BY),
        // ~20% without a photo to check the placeholder avatar
        photo: photoRoll >= 0.2,
        photoKey: pick(female ? FEMALE_PHOTOS : MALE_PHOTOS),
        photoVisibility: r() < 0.15 ? "APPROVED_ONLY" : "ALL_MEMBERS",
        shareContact: r() < 0.4,
        // ~15% without a biodata PDF
        biodata: r() >= 0.15,
      });
    });
  }
  return out;
}
