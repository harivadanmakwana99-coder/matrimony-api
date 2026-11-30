/**
 * LOCAL DEMO SERVER — `npm run dev:demo`
 *
 * Runs the real API (same routes, services and business rules) on in-memory
 * repositories, seeded with dummy 500 પાટણવાડા રોહિત સમાજ profiles, photos, biodata
 * PDFs and access requests in every state, so the web and admin apps can be
 * explored without a Firebase project. Data resets on every restart.
 * Refuses to run in production.
 */
import { randomBytes } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { existsSync, readFileSync } from 'node:fs';
import type { Gender } from '@/shared';
import { loadEnv } from '@/config/env';
import { createLogger } from '@/lib/logger';
import { createApp } from '@/app';
import { buildContainer } from '@/container';
import { createInMemoryInfra } from '@/infrastructure/memory/inMemoryInfra';
import { SharpImageProcessor } from '@/infrastructure/images/imageProcessor';
import { AuthEmails } from '@/infrastructure/mail/authEmails';
import { ConsoleMailer } from '@/infrastructure/mail/mailer';
import { biodataPdf } from './biodataPdf';
import { DemoFileStorage } from './demoStorage';
import { bulkPeople } from './bulkPeople';

if (process.env.NODE_ENV === 'production') {
  console.error('The demo server must never run in production.');
  process.exit(1);
}

const PORT = Number(process.env.DEMO_PORT ?? 4000);
const env = loadEnv({
  NODE_ENV: 'development',
  LOG_LEVEL: 'warn',
  APP_NAME: 'Sagpan',
  WEB_APP_URL: 'http://localhost:5173',
  CORS_ORIGINS: 'http://localhost:5173,http://localhost:5174',
  JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
  FIREBASE_PROJECT_ID: 'demo',
  FIREBASE_STORAGE_BUCKET: 'demo',
  EMAIL_NOTIFICATIONS: 'false',
});
const logger = createLogger('warn', true);

const storage = new DemoFileStorage();
const base = createInMemoryInfra();
const infra = {
  ...base,
  storage,
  images: new SharpImageProcessor(),
  hasher: undefined, // real Argon2
  emails: new AuthEmails(new ConsoleMailer(logger), env.APP_NAME, env.WEB_APP_URL),
};
// Rate limits off: seeding registers many accounts in a burst, and this is a local-only demo.
const container = buildContainer(env, logger, infra, { rateLimit: false });
const app = createApp(container, { corsOrigins: env.CORS_ORIGINS, trustProxy: 0, logger, httpLogging: false });

// ------------------------------------------------------------------ seed data

export const DEMO_ACCOUNTS = {
  member: { email: 'demo@sagpan.local', password: 'Demo@1234' },
  memberFemale: { email: 'komal@sagpan.local', password: 'Demo@1234' },
  admin: { email: 'admin@sagpan.local', password: 'Admin@1234' },
};

type Edu = 'SSC' | 'HSC' | 'DIPLOMA' | 'BACHELORS' | 'MASTERS' | 'PROFESSIONAL' | 'DOCTORATE';
export interface Person {
  key: string;
  gol: 'GOL_27' | 'GOL_42' | 'GOL_100' | 'GOL_282' | 'PATANWADA_500';
  name: string;
  gender: Gender;
  dob: string;
  heightCm: number;
  city: string;
  edu: Edu;
  eduDetails: string;
  profession: string;
  jobTitle: string;
  company: string;
  income: string;
  about: string;
  family: string;
  father: string;
  mother: string;
  siblings: string;
  native: string;
  createdBy?: string;
  maritalStatus?: 'NEVER_MARRIED' | 'DIVORCED' | 'WIDOWED';
  /** Reuse another profile's stock photos (bulk profiles). Defaults to `key`. */
  photoKey?: string;
  /** false = no biodata PDF uploaded. */
  biodata?: boolean;
  email?: string;
  photo?: boolean;
  photoVisibility?: 'ALL_MEMBERS' | 'APPROVED_ONLY';
  shareContact?: boolean;
}

const SAMAJ = '500 પાટણવાડા રોહિત સમાજ';

const people: Person[] = [
  // ---------------- women
  { key: 'komal', gol: 'GOL_100', name: 'Komal Solanki', gender: 'FEMALE', dob: '1997-08-14', heightCm: 160, city: 'Vadodara', edu: 'MASTERS', eduDetails: 'M.Ed.', profession: 'TEACHER', jobTitle: 'Senior Teacher', company: 'Navrachana School', income: 'INR_5_10L', about: 'હું શિક્ષિકા છું અને બાળકોને ભણાવવાનો મને ખૂબ શોખ છે. પરિવાર, સંગીત અને ગરબા મને ગમે છે. સરળ, સમજદાર અને પરિવારને મહત્વ આપતા જીવનસાથીની શોધમાં છું.', family: 'સંયુક્ત અને સંસ્કારી પરિવાર. પિતા સરકારી નોકરીમાંથી નિવૃત્ત, માતા ગૃહિણી.', father: 'નિવૃત્ત સરકારી કર્મચારી', mother: 'ગૃહિણી', siblings: '1 મોટો ભાઈ (પરિણીત)', native: 'Padra', email: DEMO_ACCOUNTS.memberFemale.email, photo: true, shareContact: true },
  { key: 'nisha', gol: 'GOL_42', name: 'Nisha Parmar', gender: 'FEMALE', dob: '1998-03-02', heightCm: 157, city: 'Surat', edu: 'BACHELORS', eduDetails: 'B.E. Computer', profession: 'ENGINEER', jobTitle: 'Software Engineer', company: 'TCS', income: 'INR_5_10L', about: 'સોફ્ટવેર એન્જિનિયર છું. વાંચન, મુસાફરી અને નવી વાનગીઓ બનાવવાનો શોખ છે. પરિવાર સાથે સમય વિતાવવો મને ખૂબ ગમે છે.', family: 'નાનો અને પ્રેમાળ પરિવાર.', father: 'વેપાર', mother: 'શિક્ષિકા', siblings: '1 નાની બહેન', native: 'Bardoli', photo: true },
  { key: 'pooja', gol: 'GOL_100', name: 'Pooja Makwana', gender: 'FEMALE', dob: '1999-11-21', heightCm: 155, city: 'Rajkot', edu: 'DIPLOMA', eduDetails: 'Diploma in Pharmacy', profession: 'PRIVATE_JOB', jobTitle: 'Pharmacist', company: 'Apollo Pharmacy', income: 'INR_3_5L', about: 'ફાર્માસિસ્ટ તરીકે કામ કરું છું. સ્વભાવે શાંત અને હસમુખી છું. ભક્તિ સંગીત અને રંગોળી બનાવવી ગમે છે.', family: 'મધ્યમવર્ગીય સંસ્કારી પરિવાર.', father: 'ખાનગી નોકરી', mother: 'ગૃહિણી', siblings: '2 ભાઈ', native: 'Gondal', photo: true },
  { key: 'hetal', gol: 'GOL_27', name: 'Hetal Chauhan', gender: 'FEMALE', dob: '1996-05-09', heightCm: 162, city: 'Anand', edu: 'BACHELORS', eduDetails: 'B.Com', profession: 'GOVERNMENT_JOB', jobTitle: 'Clerk', company: 'Gujarat Government', income: 'INR_3_5L', about: 'સરકારી નોકરી કરું છું. જવાબદાર અને પરિવારલક્ષી છું. પ્રામાણિક અને સમજદાર જીવનસાથી ઈચ્છું છું.', family: 'પરિવારમાં માતા-પિતા અને એક ભાઈ.', father: 'ખેતી', mother: 'ગૃહિણી', siblings: '1 નાનો ભાઈ', native: 'Petlad', photo: true },
  { key: 'kinjal', gol: 'GOL_100', name: 'Kinjal Vaghela', gender: 'FEMALE', dob: '2000-01-17', heightCm: 158, city: 'Bhavnagar', edu: 'MASTERS', eduDetails: 'M.Sc. Chemistry', profession: 'PRIVATE_JOB', jobTitle: 'Lab Analyst', company: 'Nirma Ltd', income: 'INR_3_5L', about: 'રસાયણશાસ્ત્રમાં અનુસ્નાતક છું. નવું શીખવું અને મુસાફરી કરવી ગમે છે. પરિવારના મૂલ્યોમાં માનું છું.', family: 'સંયુક્ત પરિવાર.', father: 'શિક્ષક', mother: 'ગૃહિણી', siblings: '1 મોટી બહેન (પરિણીત)', native: 'Mahuva', photo: true, createdBy: 'PARENT' },
  { key: 'dhara', gol: 'GOL_282', name: 'Dhara Rathod', gender: 'FEMALE', dob: '1996-09-30', heightCm: 165, city: 'Ahmedabad', edu: 'PROFESSIONAL', eduDetails: 'Chartered Accountant', profession: 'CHARTERED_ACCOUNTANT', jobTitle: 'CA', company: 'Own practice', income: 'INR_10_20L', about: 'ચાર્ટર્ડ એકાઉન્ટન્ટ છું અને પોતાની પ્રેક્ટિસ છે. મહેનતુ અને આત્મનિર્ભર છું. શિક્ષિત અને સહયોગી જીવનસાથી ઈચ્છું છું.', family: 'શિક્ષિત પરિવાર.', father: 'બેંક અધિકારી', mother: 'શિક્ષિકા', siblings: 'એકમાત્ર સંતાન', native: 'Dholka', photo: true },
  { key: 'mittal', gol: 'PATANWADA_500', name: 'Mittal Dabhi', gender: 'FEMALE', dob: '1997-12-05', heightCm: 159, city: 'Gandhinagar', edu: 'BACHELORS', eduDetails: 'B.Sc. Nursing', profession: 'GOVERNMENT_JOB', jobTitle: 'Staff Nurse', company: 'Civil Hospital', income: 'INR_5_10L', about: 'નર્સ તરીકે સેવા આપું છું. લોકોની મદદ કરવી ગમે છે. સરળ જીવન અને ઊંચા વિચારમાં માનું છું.', family: 'નાનો પરિવાર.', father: 'વેપાર', mother: 'ગૃહિણી', siblings: '1 ભાઈ', native: 'Kalol', photo: true, shareContact: true },
  { key: 'payal', gol: 'GOL_100', name: 'Payal Gohil', gender: 'FEMALE', dob: '1998-06-23', heightCm: 154, city: 'Junagadh', edu: 'HSC', eduDetails: '12th Commerce', profession: 'SELF_EMPLOYED', jobTitle: 'Boutique owner', company: 'Payal Creations', income: 'INR_3_5L', about: 'મારું પોતાનું બુટિક છે. ભરતકામ અને ડિઝાઇનિંગનો શોખ છે. પરંપરા અને આધુનિકતા બંનેને માન આપું છું.', family: 'સંયુક્ત પરિવાર.', father: 'દરજી કામ', mother: 'ગૃહિણી', siblings: '2 બહેન', native: 'Keshod', photo: false },
  { key: 'bhavika', gol: 'GOL_42', name: 'Bhavika Chavda', gender: 'FEMALE', dob: '1999-04-11', heightCm: 161, city: 'Mehsana', edu: 'BACHELORS', eduDetails: 'BBA', profession: 'PRIVATE_JOB', jobTitle: 'HR Executive', company: 'Adani Group', income: 'INR_5_10L', about: 'એચઆર ક્ષેત્રમાં કામ કરું છું. લોકો સાથે વાતચીત કરવી અને નવું શીખવું ગમે છે. ફોટા ફક્ત મંજૂર સભ્યોને જ દેખાશે.', family: 'પ્રેમાળ પરિવાર.', father: 'ખાનગી નોકરી', mother: 'ગૃહિણી', siblings: '1 નાનો ભાઈ', native: 'Visnagar', photo: true, photoVisibility: 'APPROVED_ONLY' },
  { key: 'riddhi', gol: 'GOL_100', name: 'Riddhi Rohit', gender: 'FEMALE', dob: '1997-02-26', heightCm: 163, city: 'Nadiad', edu: 'MASTERS', eduDetails: 'M.Tech Civil', profession: 'ENGINEER', jobTitle: 'Site Engineer', company: 'L&T', income: 'INR_5_10L', about: 'સિવિલ એન્જિનિયર છું. મહેનત અને પ્રામાણિકતામાં માનું છું. ગરબા અને પ્રવાસ મારા શોખ છે.', family: 'શિક્ષિત પરિવાર.', father: 'એન્જિનિયર', mother: 'ગૃહિણી', siblings: '1 મોટો ભાઈ', native: 'Kapadvanj', photo: true },
  // ---------------- men
  { key: 'rajesh', gol: 'GOL_100', name: 'Rajesh Parmar', gender: 'MALE', dob: '1994-10-12', heightCm: 175, city: 'Ahmedabad', edu: 'BACHELORS', eduDetails: 'B.E. Mechanical', profession: 'ENGINEER', jobTitle: 'Production Engineer', company: 'Torrent Power', income: 'INR_5_10L', about: 'મિકેનિકલ એન્જિનિયર છું. ક્રિકેટ, સંગીત અને પરિવાર સાથે સમય વિતાવવો ગમે છે. સંસ્કારી અને સમજદાર જીવનસાથીની શોધમાં છું.', family: 'સંયુક્ત પરિવાર, આપણા સમાજમાં સક્રિય.', father: 'નિવૃત્ત શિક્ષક', mother: 'ગૃહિણી', siblings: '1 નાની બહેન', native: 'Viramgam', email: DEMO_ACCOUNTS.member.email, photo: true, shareContact: true },
  { key: 'amit', gol: 'GOL_27', name: 'Amit Solanki', gender: 'MALE', dob: '1995-03-19', heightCm: 172, city: 'Vadodara', edu: 'MASTERS', eduDetails: 'MBA Finance', profession: 'PRIVATE_JOB', jobTitle: 'Bank Manager', company: 'HDFC Bank', income: 'INR_10_20L', about: 'બેંકમાં મેનેજર છું. વાંચન અને મુસાફરીનો શોખ છે. પરિવારને પ્રાથમિકતા આપું છું.', family: 'નાનો પરિવાર.', father: 'વેપાર', mother: 'ગૃહિણી', siblings: '1 મોટી બહેન', native: 'Karjan', photo: true },
  { key: 'vishal', gol: 'GOL_100', name: 'Vishal Makwana', gender: 'MALE', dob: '1996-07-07', heightCm: 178, city: 'Surat', edu: 'BACHELORS', eduDetails: 'B.Com', profession: 'BUSINESS', jobTitle: 'Textile business', company: 'Makwana Textiles', income: 'INR_10_20L', about: 'કાપડનો વેપાર કરું છું. મહેનતુ અને ખુશમિજાજી છું. ધાર્મિક અને પરિવારલક્ષી જીવનસાથી ઈચ્છું છું.', family: 'સંયુક્ત વેપારી પરિવાર.', father: 'વેપાર', mother: 'ગૃહિણી', siblings: '2 ભાઈ', native: 'Navsari', photo: true },
  { key: 'hardik', gol: 'GOL_282', name: 'Hardik Chauhan', gender: 'MALE', dob: '1993-12-28', heightCm: 170, city: 'Rajkot', edu: 'DOCTORATE', eduDetails: 'Ph.D. Physics', profession: 'TEACHER', jobTitle: 'Assistant Professor', company: 'Saurashtra University', income: 'INR_10_20L', about: 'યુનિવર્સિટીમાં પ્રોફેસર છું. વિજ્ઞાન અને શિક્ષણ મારો રસ છે. સરળ સ્વભાવનો છું.', family: 'શિક્ષિત પરિવાર.', father: 'શિક્ષક', mother: 'શિક્ષિકા', siblings: '1 ભાઈ', native: 'Morbi', photo: true },
  { key: 'jignesh', gol: 'PATANWADA_500', name: 'Jignesh Rathod', gender: 'MALE', dob: '1995-08-03', heightCm: 168, city: 'Ahmedabad', edu: 'DIPLOMA', eduDetails: 'Diploma Electrical', profession: 'GOVERNMENT_JOB', jobTitle: 'Technician', company: 'GEB', income: 'INR_3_5L', about: 'વીજ વિભાગમાં નોકરી કરું છું. પ્રામાણિક અને મહેનતુ છું. સંસ્કારી જીવનસાથી ઈચ્છું છું.', family: 'મધ્યમવર્ગીય પરિવાર.', father: 'ખેતી', mother: 'ગૃહિણી', siblings: '1 બહેન', native: 'Sanand', photo: true },
  { key: 'nilesh', gol: 'GOL_100', name: 'Nilesh Vaghela', gender: 'MALE', dob: '1997-01-15', heightCm: 174, city: 'Bhavnagar', edu: 'BACHELORS', eduDetails: 'B.Pharm', profession: 'SELF_EMPLOYED', jobTitle: 'Medical store owner', company: 'Shree Medical', income: 'INR_5_10L', about: 'મેડિકલ સ્ટોર ચલાવું છું. સમાજસેવા અને ગરબા ગમે છે.', family: 'સંયુક્ત પરિવાર.', father: 'વેપાર', mother: 'ગૃહિણી', siblings: '1 ભાઈ, 1 બહેન', native: 'Talaja', photo: true },
  // ---------------- 100 generated profiles (50 women, 50 men), see bulkPeople.ts
  ...bulkPeople(),
];

async function seed() {
  const http = request(app);
  const tokens = new Map<string, { id: string; auth: { Authorization: string } }>();

  for (const [i, p] of people.entries()) {
    const email = p.email ?? `${p.key}@sagpan.local`;
    const mobile = `+9198${String(76543200 + i).padStart(8, '0')}`;
    const reg = await http
      .post('/api/v1/auth/register')
      .send({ fullName: p.name, email, mobile, password: 'Demo@1234', confirmPassword: 'Demo@1234', preferredLanguage: 'gu', acceptTerms: true });
    if (reg.status !== 201) throw new Error(`seed register ${p.key}: ${JSON.stringify(reg.body)}`);
    const id = reg.body.data.user.id as string;
    const auth = { Authorization: `Bearer ${reg.body.data.accessToken}` };
    // Demo accounts are pre-verified (no SMS/email in demo mode).
    await base.users.markEmailVerified(id, new Date());
    await base.users.markMobileVerified(id, mobile, new Date());
    tokens.set(p.key, { id, auth });

    const ok = (r: request.Response, what: string) => {
      if (r.status >= 300) throw new Error(`seed ${what} ${p.key}: ${JSON.stringify(r.body)}`);
    };
    ok(await http.put('/api/v1/profile/me/basic').set(auth).send({
      fullName: p.name, gender: p.gender, dateOfBirth: p.dob, heightCm: p.heightCm, maritalStatus: p.maritalStatus ?? 'NEVER_MARRIED',
      city: p.city, state: 'Gujarat', country: 'India', profileCreatedBy: p.createdBy ?? 'SELF',
    }), 'basic');
    ok(await http.put('/api/v1/profile/me/career').set(auth).send({
      highestEducation: p.edu, educationDetails: p.eduDetails, college: null, profession: p.profession,
      jobTitle: p.jobTitle, company: p.company, annualIncome: p.income, workLocation: p.city,
    }), 'career');
    ok(await http.put('/api/v1/profile/me/personal').set(auth).send({
      religion: 'HINDU', gol: p.gol, community: SAMAJ, motherTongue: 'GUJARATI', languagesKnown: ['GUJARATI', 'HINDI', 'ENGLISH'],
      familyType: p.family.includes('સંયુક્ત') ? 'JOINT' : 'NUCLEAR', fatherOccupation: p.father, motherOccupation: p.mother,
      siblings: p.siblings, nativePlace: p.native, familyDetails: p.family, aboutMe: p.about,
    }), 'personal');
    const myAge = new Date().getFullYear() - Number(p.dob.slice(0, 4));
    ok(await http.put('/api/v1/profile/me/preferences').set(auth).send(
      p.gender === 'MALE'
        ? { ageMin: Math.max(21, myAge - 6), ageMax: myAge, heightMinCm: 150, heightMaxCm: p.heightCm, educations: ['BACHELORS', 'MASTERS'], professions: [], maritalStatuses: ['NEVER_MARRIED'], religions: ['HINDU'], locations: ['Ahmedabad', 'Vadodara', 'Surat', 'Gandhinagar'], partnerExpectations: 'શિક્ષિત, સંસ્કારી અને પરિવારને માન આપનાર જીવનસાથી.', lifeGoals: 'પરિવાર સાથે સુખી અને સાદું જીવન, બાળકોને સારા સંસ્કાર.', marriageExpectations: 'સાદગીપૂર્ણ લગ્ન, બંને પરિવારની સંમતિથી.', additionalPreferences: SAMAJ + 'માંથી જ.' }
        : { ageMin: myAge, ageMax: myAge + 6, heightMinCm: p.heightCm + 5, heightMaxCm: 190, educations: ['BACHELORS', 'MASTERS', 'DOCTORATE'], professions: [], maritalStatuses: ['NEVER_MARRIED'], religions: ['HINDU'], locations: [], partnerExpectations: 'સમજદાર, પ્રામાણિક અને મહિલાઓનું સન્માન કરનાર જીવનસાથી.', lifeGoals: 'કારકિર્દી અને પરિવાર બંનેમાં સંતુલન.', marriageExpectations: 'પરંપરાગત વિધિથી લગ્ન.', additionalPreferences: null },
    ), 'preferences');

    // Real stock portraits (Unsplash License, see photos/CREDITS.md) — demo only.
    // Up to 3 photos per profile: <key>.jpg (main), <key>-2.jpg, <key>-3.jpg
    const photoKey = p.photoKey ?? p.key;
    for (const suffix of ['', '-2', '-3']) {
      const photoFile = new URL(`./photos/${photoKey}${suffix}.jpg`, import.meta.url);
      if (p.photo !== false && existsSync(photoFile)) {
        ok(await http.post('/api/v1/profile/me/photos').set(auth).attach('file', readFileSync(photoFile), `${photoKey}${suffix}.jpg`), 'photo');
      }
    }
    if (p.biodata !== false) {
      const pdf = biodataPdf({
        name: p.name,
        rows: [
          ['Date of birth', p.dob], ['Height', `${p.heightCm} cm`], ['City', `${p.city}, Gujarat`], ['Native place', p.native],
          ['Education', p.eduDetails], ['Occupation', `${p.jobTitle}, ${p.company}`], ['Religion', 'Hindu'], ['Community', '500 Patanwada Rohit Samaj'],
          ['Mother tongue', 'Gujarati'], ['Contact', 'Shared via Sagpan after approval'],
        ],
        about: `${p.name.split(' ')[0]} is a member of the 500 Patanwada Rohit Samaj from ${p.city}. This is a demo biodata created to test the biodata viewer and download flow.`,
      });
      ok(await http.put('/api/v1/profile/me/biodata').set(auth).attach('file', pdf, `${p.name.replace(/\s+/g, '_')}_Biodata.pdf`), 'biodata');
    }

    await http.put('/api/v1/privacy').set(auth).send({
      profileVisibility: 'ALL_MEMBERS', photoVisibility: p.photoVisibility ?? 'ALL_MEMBERS',
      mobileVisibility: p.shareContact ? 'APPROVED_ONLY' : 'HIDDEN', emailVisibility: p.shareContact ? 'APPROVED_ONLY' : 'HIDDEN',
      allowAccessRequests: true, emailNotifications: false,
    });
  }

  const T = (k: string) => tokens.get(k)!;
  const send = async (from: string, to: string, message?: string) =>
    (await http.post('/api/v1/access-requests').set(T(from).auth).send({ ownerId: T(to).id, message })).body.data.id as string;
  const act = (who: string, reqId: string, action: 'approve' | 'reject' | 'revoke' | 'cancel') =>
    http.post(`/api/v1/access-requests/${reqId}/${action}`).set(T(who).auth);

  // Rajesh (demo male) — requests in every state
  await act('komal', await send('rajesh', 'komal', 'નમસ્તે, અમારો પરિવાર આપના પરિવાર સાથે વાત આગળ વધારવા ઈચ્છે છે.'), 'approve');
  await send('rajesh', 'nisha', 'નમસ્તે, આપની પ્રોફાઇલ ગમી. બાયોડેટા જોવા વિનંતી.');
  await act('pooja', await send('rajesh', 'pooja'), 'reject');
  const hetal = await send('rajesh', 'hetal');
  await act('hetal', hetal, 'approve');
  await act('hetal', hetal, 'revoke');
  await send('kinjal', 'rajesh', 'નમસ્તે, મારા માતા-પિતા આપના પરિવાર સાથે વાત કરવા ઈચ્છે છે.');
  await send('dhara', 'rajesh');
  await act('rajesh', await send('mittal', 'rajesh', 'જય શ્રી કૃષ્ણ, આપનો બાયોડેટા જોવા વિનંતી.'), 'approve');
  // Riddhi approved Rajesh — shows all 3 photos + full biodata (her contact stays private)
  await act('riddhi', await send('rajesh', 'riddhi', 'નમસ્તે, આપનો બાયોડેટા જોવા વિનંતી.'), 'approve');

  // Komal (demo female)
  await send('amit', 'komal', 'નમસ્તે, આપની પ્રોફાઇલ ખૂબ ગમી.');
  await send('vishal', 'komal');
  await send('komal', 'hardik');

  // Admin account + moderation/report data
  const admin = await http.post('/api/v1/auth/register').send({ fullName: 'Samaj Admin', email: DEMO_ACCOUNTS.admin.email, mobile: '+919800000001', password: DEMO_ACCOUNTS.admin.password, confirmPassword: DEMO_ACCOUNTS.admin.password, preferredLanguage: 'gu', acceptTerms: true });
  const adminId = admin.body.data.user.id as string;
  await base.users.markEmailVerified(adminId, new Date());
  await base.users.markMobileVerified(adminId, '+919800000001', new Date());
  await base.users.update(adminId, { roles: ['USER', 'SUPER_ADMIN'] });

  const adminLogin = await http.post('/api/v1/admin/auth/login').send({ email: DEMO_ACCOUNTS.admin.email, password: DEMO_ACCOUNTS.admin.password });
  const adminAuth = { Authorization: `Bearer ${adminLogin.body.data.accessToken}` };
  // approve most photos & documents, leave a few pending for the moderation queue
  const pendingKeep = new Set([T('nilesh').id, T('jignesh').id, T('riddhi').id]);
  for (const kind of ['photos', 'documents'] as const) {
    // Collect every pending item first (approving shifts the pages).
    const items: Array<{ id: string; userId: string }> = [];
    for (let page = 1; ; page++) {
      const list = await http.get(`/api/v1/admin/moderation/${kind}?pageSize=50&page=${page}`).set(adminAuth);
      items.push(...(list.body.data as typeof items));
      if (list.body.data.length < 50) break;
    }
    for (const item of items) {
      if (!pendingKeep.has(item.userId)) await http.patch(`/api/v1/admin/moderation/${kind}/${item.id}`).set(adminAuth).send({ status: 'APPROVED' });
    }
  }
  for (const k of ['komal', 'rajesh', 'riddhi', 'dhara']) {
    await http.post(`/api/v1/admin/users/${T(k).id}/verify`).set(adminAuth).send({ verified: true });
  }
  await http.post('/api/v1/reports').set(T('komal').auth).send({ reportedUserId: T('jignesh').id, reason: 'FAKE_PROFILE', details: 'Demo report: profile details seem inconsistent.' });

  await http.put('/api/v1/admin/content/about').set(adminAuth).send({
    title: { gu: 'અમારા વિશે', en: 'About us' },
    body: { gu: `${SAMAJ}ના પરિવારોને જોડવા માટે આ પ્લેટફોર્મ બનાવવામાં આવ્યું છે.\n\nઅહીં દરેક બાયોડેટા ફક્ત સભ્યની મંજૂરીથી જ શેર થાય છે.`, en: 'This platform connects families of the 500 Patanwada Rohit Samaj.\n\nEvery biodata is shared only with the member’s approval.' },
  });
}

const t0 = Date.now();
await seed();

const server = express();
server.disable('x-powered-by');
server.get('/api/v1/demo-files/*filePath', storage.serve);
server.use(app);
server.listen(PORT, () => {
  const line = '─'.repeat(64);
  console.log(`\n${line}\n  DEMO API ready on http://localhost:${PORT}  (seeded in ${Date.now() - t0} ms)\n  In-memory data — resets on restart. Never use in production.\n${line}`);
  console.log(`  Member app  http://localhost:5173   (matrimony-web:  npm run dev)`);
  console.log(`  Admin app   http://localhost:5174   (matrimony-admin: npm run dev)\n`);
  console.log(`  Member (male)    ${DEMO_ACCOUNTS.member.email.padEnd(22)} ${DEMO_ACCOUNTS.member.password}`);
  console.log(`  Member (female)  ${DEMO_ACCOUNTS.memberFemale.email.padEnd(22)} ${DEMO_ACCOUNTS.memberFemale.password}`);
  console.log(`  Admin            ${DEMO_ACCOUNTS.admin.email.padEnd(22)} ${DEMO_ACCOUNTS.admin.password}`);
  console.log(`  Other members    <firstname>@sagpan.local  Demo@1234   (e.g. nisha@sagpan.local)`);
  console.log(`  Bulk members     <firstname><nn>@sagpan.local  Demo@1234   (e.g. bhumi01@, ajay01@)\n${line}\n`);
});
