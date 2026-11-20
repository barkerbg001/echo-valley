// Static content: names, streets, shop types and their opening hours.
import { hm } from './constants.js';

export const FIRST_NAMES = [
  'Ava', 'Ben', 'Chloe', 'Daniel', 'Ella', 'Finn', 'Grace', 'Harry', 'Isla', 'Jack', 'Kiara', 'Leo', 'Maya', 'Noah',
  'Olivia', 'Priya', 'Quinn', 'Ruby', 'Sam', 'Thandi', 'Uma', 'Victor', 'Willa', 'Xavier', 'Yusuf', 'Zara', 'Amara',
  'Bongani', 'Cara', 'Dev', 'Esme', 'Femi', 'Gus', 'Hana', 'Ibrahim', 'Jade', 'Kofi', 'Lerato', 'Mateo', 'Nia',
  'Oscar', 'Pippa', 'Rafael', 'Sipho', 'Tess', 'Vusi', 'Wanjiru', 'Yara', 'Arthur', 'Beatrice', 'Cyril', 'Dorothy',
  'Edith', 'Frank', 'Gloria', 'Harold', 'Irene', 'Joyce', 'Leonard', 'Margaret', 'Neville', 'Patience', 'Rosa', 'Stan',
];

export const SURNAMES = [
  'Abbott', 'Bello', 'Chen', 'Dlamini', 'Evans', 'Fischer', 'Gupta', 'Hughes', 'Ivanova', 'Jones', 'Khumalo', 'Lopez',
  'Mensah', 'Naidoo', 'Okafor', 'Patel', 'Quinn', 'Rossi', 'Silva', 'Tanaka', 'Umar', 'Van Wyk', 'Walsh', 'Young',
  'Zulu', 'Botha', 'Carter', 'Mokoena', 'Nguyen', 'Osei', 'Pillay', 'Reyes',
];

export const STREET_NAMES_H = ['Acacia Road', 'Willow Avenue', 'Harbour Street', 'Jacaranda Way', 'Kestrel Road', 'Orchard Row'];
export const STREET_NAMES_V = ['Birch Lane', 'Station Road', 'Chapel Street', 'Mill Lane', 'Fern Close', 'Rowan Drive', 'Linden Walk'];
export const MAIN_STREET_NAMES = ['Market Street', 'High Street', 'Church Street', 'Main Road'];
export const SCHOOL_NAMES = ['Riverside Primary & High', 'Oakfield Community School', 'St Brigid\'s School', 'Hillcrest Academy'];
export const PARK_NAMES = ['Jubilee Park', 'Fountain Gardens', 'Willowmere Park', 'Commons Green'];
export const HUB_NAMES = ['Market Taxi Rank', 'Central Taxi Rank', 'Station Square Rank'];

const everyDay = (h) => [h, h, h, h, h, h, h];

/**
 * Shop types. `hours` is indexed by weekday (0 = Monday); null = closed that day.
 * `category` is the errand need it satisfies.
 */
export const SHOP_TYPES = {
  grocer: {
    label: 'Grocer', category: 'groceries', names: ['Fresh Market', 'Corner Grocer', 'Green Basket', 'Daily Pantry'],
    hours: [[hm(7), hm(20)], [hm(7), hm(20)], [hm(7), hm(20)], [hm(7), hm(20)], [hm(7), hm(20)], [hm(7), hm(19)], [hm(9), hm(14)]],
    color: '#6aa84f', staff: 2, dwell: [18, 30],
  },
  bakery: {
    label: 'Bakery', category: 'bread', names: ['Rising Loaf', 'Crumb & Co', 'The Oven Door', 'Golden Crust'],
    hours: [[hm(6, 30), hm(15)], [hm(6, 30), hm(15)], [hm(6, 30), hm(15)], [hm(6, 30), hm(15)], [hm(6, 30), hm(15)], [hm(7), hm(13)], null],
    color: '#e69138', staff: 1, dwell: [6, 12],
  },
  cafe: {
    label: 'Café', category: 'coffee', names: ['Kettle & Cup', 'Bean There', 'Morning Star Café', 'The Corner Cup'],
    hours: everyDay([hm(7, 30), hm(17)]),
    color: '#a64d79', staff: 2, dwell: [25, 45],
  },
  pharmacy: {
    label: 'Pharmacy', category: 'pharmacy', names: ['Green Cross Pharmacy', 'Wellbeing Chemist', 'Parkside Pharmacy'],
    hours: [[hm(8, 30), hm(18)], [hm(8, 30), hm(18)], [hm(8, 30), hm(18)], [hm(8, 30), hm(18)], [hm(8, 30), hm(18)], [hm(9), hm(13)], null],
    color: '#3d85c6', staff: 1, dwell: [8, 15],
  },
  hardware: {
    label: 'Hardware', category: 'hardware', names: ['Nuts & Bolts', 'Handy Hardware', 'The Toolbox'],
    hours: [[hm(8), hm(17)], [hm(8), hm(17)], [hm(8), hm(17)], [hm(8), hm(17)], [hm(8), hm(17)], [hm(8), hm(14)], null],
    color: '#cc0000', staff: 1, dwell: [10, 20],
  },
  books: {
    label: 'Bookshop', category: 'books', names: ['Dog-Eared Books', 'Paper Lantern', 'Chapter & Verse'],
    hours: [null, [hm(10), hm(18)], [hm(10), hm(18)], [hm(10), hm(18)], [hm(10), hm(18)], [hm(10), hm(18)], [hm(10), hm(16)]],
    color: '#674ea7', staff: 1, dwell: [15, 35],
  },
  butcher: {
    label: 'Butcher', category: 'meat', names: ['Prime Cuts', "The Butcher's Block", 'Market Meats'],
    hours: [[hm(8), hm(17, 30)], [hm(8), hm(17, 30)], [hm(8), hm(17, 30)], [hm(8), hm(17, 30)], [hm(8), hm(17, 30)], [hm(8), hm(14)], null],
    color: '#990000', staff: 1, dwell: [8, 14],
  },
  corner: {
    label: 'Corner Shop', category: 'groceries', names: ['Neighbourhood Corner Shop', 'Pop-In Corner Shop', 'Late Lamp Corner Shop'],
    hours: everyDay([hm(7), hm(21)]),
    color: '#f1c232', staff: 0, dwell: [8, 15],
  },
};

/** Shop types the player can open on a vacant plot. */
export const PLAYER_SHOP_TYPES = ['corner', 'bakery', 'cafe'];

/** Shop types every generated commercial strip must contain. */
export const REQUIRED_SHOPS = ['grocer', 'bakery', 'cafe'];
export const OPTIONAL_SHOPS = ['pharmacy', 'hardware', 'books', 'butcher'];

export const HOUSE_STYLES = ['cottage', 'gable', 'hip', 'flat', 'tall'];
export const HOUSE_COLORS = ['#f4d6a0', '#e8b4a0', '#c9dbb2', '#f2e8cf', '#b8d4e3', '#e6c7d9', '#f6c98a', '#d9c3a5', '#c7d6c1'];
export const ROOF_COLORS = ['#b5523b', '#8c4a3a', '#5f6f7a', '#a0663c', '#6d5a4b', '#3f5e5a', '#9b3d3d'];

export const PERSON_COLORS = {
  worker: '#2f6fb0',
  commuter: '#5a4fa3',
  student: '#e0a020',
  retiree: '#8a6b5c',
  homemaker: '#3c9a6b',
  marshal: '#e0562d',
  teacher: '#2f9aa0',
};

export const OFFICE_NAMES = [
  'Harbour Insurance', 'Meridian Bank', 'Coastline Media', 'Basalt Engineering', 'Northwind Logistics', 'Civic Records Office',
  'Lighthouse Legal', 'Quarry Lane Architects', 'Seaview Clinic', 'Tidewater Telecom', 'Summit Software', 'Ember Energy',
  'Pumice Publishing', 'Granite Trust', 'Kelp & Co Design', 'Regional Health Board', 'Driftwood Studios', 'Anchor Accountants',
];
export const OFFICE_COLORS = ['#c9d3da', '#b7c4cf', '#d8d2c6', '#a9b8c2', '#cfc6b8', '#9fb0bd', '#e1d9cc', '#bcc7c0'];
export const CITY_QUARTERS = ['Market Mile', 'Civic Quarter', 'Harbourside'];
export const REGION_NAMES = {
  suburbs: ['Maple Green', 'Fernhill', 'Larkspur', 'Oakbrook', 'Willowmere', 'Ashby Vale'],
  city: ['Port Calder', 'Kestrel Bay', 'Stonehaven', 'Ember Harbour'],
  volcano: ['Mount Cinder', 'Ashcrown Peak', 'Mount Kael', 'Scoria Dome'],
  forest: ['Blackwood Forest', 'Hartwood', 'Fenwick Woods', 'Mossy Hollow'],
  hills: ['Heather Downs', 'Sheepwalk Hills', 'Gorse Ridge'],
  beach: ['Sandy Cove', 'Shell Beach', 'Gull Strand', 'Silver Sands'],
  lake: ['Mirror Tarn', 'Heron Pool', 'Reed Lake'],
};
