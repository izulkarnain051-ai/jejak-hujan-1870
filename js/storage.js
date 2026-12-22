// js/storage.js — Auto-save kemajuan 10 babak, Rakan Setugas, Meter Kepercayaan, Analisis Pantas & XP

const STORAGE_KEY = 'jejak_hujan_1870_save_v1';
const TOTAL_CASES = 10;

const RANKS = [
  { minXp: 0, title: 'Penyiasat Baharu' },
  { minXp: 150, title: 'Inspektor Muda' },
  { minXp: 350, title: 'Detektif Utama' },
  { minXp: 600, title: 'Legenda Bandar 1870' },
  { minXp: 950, title: 'Penguasa Konspirasi' },
  { minXp: 1300, title: 'Penjaga Fajar 1870' }
];

export function computeRank(xp) {
  let current = RANKS[0].title;
  for (const r of RANKS) {
    if (xp >= r.minXp) {
      current = r.title;
    }
  }
  return current;
}

function createEmptyCaseState() {
  return {
    stars: 3,
    evidence: [],
    collectedCoins: [],
    questioned: [],
    paidInformants: [],
    alibiBroken: false,
    solved: false,
    quickAnalysisUsed: false,
    analyzedEvidence: {}
  };
}

export function getDefaultSave() {
  const cases = {};
  for (let i = 1; i <= TOTAL_CASES; i++) cases[i] = createEmptyCaseState();
  return {
    currentCase: 1,
    unlockedCases: [1],
    completedCases: [],
    xp: 0,
    coins: 0,
    sfxEnabled: true,
    companionId: 'COMP-HARITH',
    companionTrust: 100,
    cases
  };
}

export class StorageManager {
  constructor() {
    this.data = this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return getDefaultSave();
      const parsed = JSON.parse(raw);
      const base = getDefaultSave();
      const merged = {
        ...base,
        ...parsed,
        cases: { ...base.cases }
      };
      for (let i = 1; i <= TOTAL_CASES; i++) {
        merged.cases[i] = {
          ...createEmptyCaseState(),
          ...(parsed.cases && parsed.cases[i] ? parsed.cases[i] : {})
        };
      }
      if (!['COMP-HARITH', 'COMP-CLARA'].includes(merged.companionId)) {
        merged.companionId = 'COMP-HARITH';
      }
      merged.companionTrust = Math.max(0, Math.min(100, Number.isFinite(merged.companionTrust) ? merged.companionTrust : 100));
      return merged;
    } catch {
      return getDefaultSave();
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Abaikan ralat kuota jika mod peribadi pelayar menyekat storan
    }
  }

  getCaseState(caseId) {
    if (!this.data.cases[caseId]) {
      this.data.cases[caseId] = createEmptyCaseState();
    }
    return this.data.cases[caseId];
  }

  resetCase(caseId) {
    this.data.cases[caseId] = createEmptyCaseState();
    this.save();
  }

  resetAll() {
    this.data = getDefaultSave();
    this.save();
  }

  setCompanion(companionId) {
    if (companionId === 'COMP-HARITH' || companionId === 'COMP-CLARA') {
      this.data.companionId = companionId;
      this.save();
    }
  }

  adjustTrust(delta) {
    this.data.companionTrust = Math.max(0, Math.min(100, this.data.companionTrust + delta));
    this.save();
    return this.data.companionTrust;
  }

  markQuickAnalysisUsed(caseId, evId, isRedHerring) {
    const cs = this.getCaseState(caseId);
    cs.quickAnalysisUsed = true;
    cs.analyzedEvidence = cs.analyzedEvidence || {};
    cs.analyzedEvidence[evId] = isRedHerring ? 'red_herring' : 'genuine';
    this.save();
  }

  setCurrentCase(caseId) {
    this.data.currentCase = caseId;
    if (!this.data.unlockedCases.includes(caseId)) {
      this.data.unlockedCases.push(caseId);
    }
    this.save();
  }

  addEvidence(caseId, evidenceId) {
    const cs = this.getCaseState(caseId);
    if (!cs.evidence.includes(evidenceId)) {
      cs.evidence.push(evidenceId);
      this.save();
      return true;
    }
    return false;
  }

  addCoin(caseId, coinId) {
    const cs = this.getCaseState(caseId);
    if (!cs.collectedCoins.includes(coinId)) {
      cs.collectedCoins.push(coinId);
      this.data.coins += 1;
      this.save();
      return true;
    }
    return false;
  }

  spendCoin() {
    if (this.data.coins > 0) {
      this.data.coins -= 1;
      this.save();
      return true;
    }
    return false;
  }

  markQuestioned(caseId, npcId) {
    const cs = this.getCaseState(caseId);
    if (!cs.questioned.includes(npcId)) {
      cs.questioned.push(npcId);
      this.save();
    }
  }

  markInformantPaid(caseId, npcId) {
    const cs = this.getCaseState(caseId);
    if (!cs.paidInformants.includes(npcId)) {
      cs.paidInformants.push(npcId);
      this.save();
    }
  }

  loseStar(caseId) {
    const cs = this.getCaseState(caseId);
    cs.stars = Math.max(0, cs.stars - 1);
    this.save();
    return cs.stars;
  }

  markAlibiBroken(caseId) {
    const cs = this.getCaseState(caseId);
    cs.alibiBroken = true;
    this.save();
  }

  completeCase(caseId) {
    const cs = this.getCaseState(caseId);
    const firstTime = !cs.solved;
    cs.solved = true;
    let gainedXp = 0;
    if (!this.data.completedCases.includes(caseId)) {
      this.data.completedCases.push(caseId);
      gainedXp = 100 + (cs.stars === 3 ? 50 : 0);
      this.data.xp += gainedXp;
    } else if (firstTime) {
      gainedXp = 100;
      this.data.xp += gainedXp;
    }
    const nextCase = caseId + 1;
    if (nextCase <= TOTAL_CASES && !this.data.unlockedCases.includes(nextCase)) {
      this.data.unlockedCases.push(nextCase);
    }
    this.save();
    return { gainedXp, rank: computeRank(this.data.xp), flawless: cs.stars === 3 };
  }

  getRank() {
    return computeRank(this.data.xp);
  }
}
