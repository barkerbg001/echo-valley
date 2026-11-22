// One icon family for the whole app: Lucide, through react-icons. Named imports only, so the bundle
// carries just these. Components ask for an icon by what it means (`<Icon name="search" />`), not by
// which glyph draws it, so the set can be restyled or swapped in one place.
import {
  LuAnchor, LuArrowDown, LuArrowDownToLine, LuArrowLeft, LuArrowUp, LuArrowUpFromLine, LuBan, LuBird, LuBriefcase, LuBuilding2, LuCar, LuCheck, LuChevronDown, LuChevronUp,
  LuChevronsLeft, LuChevronsRight, LuCircle, LuCircleCheck, LuCircleDot, LuCircleHelp, LuClapperboard, LuClipboardCheck, LuClock, LuCloud, LuCloudLightning, LuCloudRain, LuCompass,
  LuConstruction, LuCopy, LuDices, LuDownload, LuEarth, LuEraser, LuEye, LuFastForward, LuFlag, LuFlame, LuFolderOpen, LuFootprints, LuHammer, LuHouse, LuInfo, LuKeyboard, LuLandmark,
  LuLayers, LuLocateFixed, LuMap, LuMapPin, LuMinus, LuMountain, LuMountainSnow, LuMousePointer2, LuMove, LuOrbit, LuPalette, LuPause, LuPawPrint, LuPencil, LuPlay, LuPlus, LuRabbit,
  LuRedo2, LuRotateCcw, LuRotateCw, LuRoute, LuRuler, LuSailboat, LuSave, LuSchool, LuSearch, LuSettings, LuShip, LuSignpost, LuSkipForward, LuSlidersHorizontal, LuSparkles, LuSquare,
  LuStar, LuStore, LuSun, LuTowerControl, LuTrainFront, LuTrash2, LuTreePine, LuTrees, LuTriangleAlert, LuUndo2, LuUpload, LuUser, LuUsers, LuVolume2, LuWaves, LuWrench, LuX, LuZap,
} from 'react-icons/lu';

const ICONS = {
  // navigation and chrome
  search: LuSearch, layers: LuLayers, tours: LuClapperboard, roads: LuRoute, selected: LuEye, settings: LuSettings, keyboard: LuKeyboard, help: LuCircleHelp, info: LuInfo,
  collapse: LuChevronsLeft, expand: LuChevronsRight, close: LuX, back: LuArrowLeft, up: LuArrowUp, down: LuArrowDown, 'chevron-up': LuChevronUp, 'chevron-down': LuChevronDown,
  planet: LuEarth, orbit: LuOrbit, placemark: LuMapPin, street: LuFootprints, compass: LuCompass, locate: LuLocateFixed, map: LuMap, measure: LuRuler, flag: LuFlag,
  // time
  play: LuPlay, pause: LuPause, skip: LuSkipForward, fast: LuFastForward, clock: LuClock, stop: LuSquare,
  // editing
  undo: LuUndo2, redo: LuRedo2, save: LuSave, export: LuDownload, import: LuUpload, open: LuFolderOpen, copy: LuCopy, rename: LuPencil, trash: LuTrash2, move: LuMove, tools: LuWrench,
  build: LuHammer, select: LuMousePointer2, erase: LuEraser, raise: LuArrowUpFromLine, lower: LuArrowDownToLine, smooth: LuWaves, level: LuMinus, paint: LuPalette, sea: LuWaves,
  terrain: LuMountain, checks: LuClipboardCheck, ok: LuCheck, done: LuCircleCheck, warn: LuTriangleAlert, blocked: LuBan, closure: LuConstruction, options: LuSlidersHorizontal,
  plus: LuPlus, minus: LuMinus, 'rotate-left': LuRotateCcw, 'rotate-right': LuRotateCw, tilt: LuMountain, dice: LuDices, scenario: LuSparkles, star: LuStar,
  // things in the world
  home: LuHouse, office: LuBuilding2, shop: LuStore, school: LuSchool, park: LuTrees, monument: LuLandmark, lighthouse: LuTowerControl, pier: LuAnchor, trail: LuSignpost,
  sidewalk: LuFootprints, tree: LuTreePine, habitat: LuPawPrint, volcano: LuFlame, peak: LuMountainSnow, person: LuUser, people: LuUsers, work: LuBriefcase, car: LuCar,
  sound: LuVolume2, boat: LuSailboat, ship: LuShip, train: LuTrainFront, animal: LuRabbit, bird: LuBird, power: LuZap,
  // weather and plan states
  clear: LuSun, overcast: LuCloud, rain: LuCloudRain, storm: LuCloudLightning, 'state-later': LuCircle, 'state-now': LuCircleDot, 'state-done': LuCircleCheck, 'state-skipped': LuBan,
};

export const ICON_NAMES = Object.keys(ICONS);

/** A decorative icon (hidden from assistive tech — the control it sits in carries the name). */
export function Icon({ name, size = '1.15em', className = '', title }) {
  const C = ICONS[name];
  if (!C) return null;
  return <C className={`icon ${className}`} size={size} aria-hidden={title ? undefined : true} title={title} focusable="false" />;
}

/** Accept either an icon name or ready-made content. */
export const asIcon = (v, size) => (typeof v === 'string' && ICONS[v] ? <Icon name={v} size={size} /> : v);

/** The Uniseed mark: a seed with eight rays. Drawn here so it is ours and scales cleanly. */
export function Logo({ size = '1em' }) {
  return (
    <svg className="icon logo-mark" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <line key={a} x1="12" y1="2.5" x2="12" y2="6" transform={`rotate(${a} 12 12)`} />)}
    </svg>
  );
}
