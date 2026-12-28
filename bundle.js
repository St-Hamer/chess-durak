/**
 * Chess Durak - Complete All-in-One Game Engine & Controller
 * Works both via file:// (double-click in explorer) and HTTP servers.
 * Google Fonts are loaded from the internet; without a network connection
 * the game keeps working with the fallback font stack from style.css.
 */

/**
 * Sound synthesizer using Web Audio API (no external asset dependencies)
 */
class SoundEffects {
    constructor() {
        this.ctx = null;
        this.enabled = true;
    }

    /**
     * Creates/resumes the AudioContext. Call this only from an explicit user
     * gesture: constructing an AudioContext during page load leaves it
     * suspended and queues start-of-game notes that all fire on the first click.
     */
    init() {
        if (!this.ctx || this.ctx.state === 'closed') {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            try {
                this.ctx = new AudioContext();
            } catch (e) {
                this.ctx = null;
                return;
            }
        }
        if (this.ctx && this.ctx.state === 'suspended' &&
            typeof this.ctx.resume === 'function') {
            try {
                const resumed = this.ctx.resume();
                if (resumed && typeof resumed.catch === 'function') {
                    resumed.catch(() => {});
                }
            } catch (e) {
                // A failed resume leaves the context suspended; later gestures retry.
            }
        }
    }

    /** True when there is a live context ready to accept scheduled notes. */
    ready() {
        return !!(this.enabled && this.ctx && this.ctx.state !== 'closed');
    }

    playTone(freq, type, duration, gain = 0.15, decay = true, delay = 0) {
        if (!this.enabled || !this.ctx || this.ctx.state === 'closed') return;

        try {
            const startAt = this.ctx.currentTime + Math.max(0, delay || 0);
            const osc = this.ctx.createOscillator();
            const gainNode = this.ctx.createGain();

            osc.type = type;
            osc.frequency.setValueAtTime(freq, startAt);

            gainNode.gain.setValueAtTime(gain, startAt);
            if (decay) {
                gainNode.gain.exponentialRampToValueAtTime(0.001, startAt + duration);
            }

            osc.connect(gainNode);
            gainNode.connect(this.ctx.destination);

            osc.start(startAt);
            osc.stop(startAt + duration);
        } catch (e) {
            console.warn('Audio error:', e);
        }
    }

    move() {
        this.playTone(320, 'sine', 0.08, 0.12);
    }

    capture() {
        if (!this.ready()) return;
        this.playTone(180, 'triangle', 0.15, 0.25);
        this.playTone(280, 'sine', 0.12, 0.15, true, 0.05);
    }

    check() {
        if (!this.ready()) return;
        this.playTone(520, 'square', 0.1, 0.15);
        this.playTone(680, 'square', 0.15, 0.18, true, 0.08);
    }

    spawn() {
        if (!this.ready()) return;
        this.playTone(440, 'triangle', 0.1, 0.1);
        this.playTone(587.33, 'triangle', 0.15, 0.12, true, 0.06);
        this.playTone(880, 'sine', 0.18, 0.1, true, 0.12);
    }

    victory() {
        if (!this.ready()) return;
        const notes = [523.25, 659.25, 783.99, 1046.50];
        notes.forEach((freq, idx) => {
            this.playTone(freq, 'triangle', 0.3, 0.2, true, idx * 0.12);
        });
    }

    defeat() {
        if (!this.ready()) return;
        const notes = [440, 370, 311, 220];
        notes.forEach((freq, idx) => {
            this.playTone(freq, 'sawtooth', 0.35, 0.15, true, idx * 0.14);
        });
    }
}
const sounds = new SoundEffects();

/**
 * Chess Durak - Piece and Suit Definitions
 */
const SUITS = {
    spades: {
        id: 'spades',
        name: 'Пики',
        symbol: '♠',
        color: '#2563eb', // Blue-Dark
        badgeClass: 'suit-spades'
    },
    clubs: {
        id: 'clubs',
        name: 'Крести',
        symbol: '♣',
        color: '#16a34a', // Emerald Green
        badgeClass: 'suit-clubs'
    },
    hearts: {
        id: 'hearts',
        name: 'Черви',
        symbol: '♥',
        color: '#e11d48', // Ruby Red
        badgeClass: 'suit-hearts'
    },
    diamonds: {
        id: 'diamonds',
        name: 'Бубни',
        symbol: '♦',
        color: '#ea580c', // Orange-Amber
        badgeClass: 'suit-diamonds'
    }
};
const PIECE_VALUES = {
    P: 100,
    N: 320,
    B: 330,
    R: 500,
    Q: 900,
    K: 20000
};
const PIECE_NAMES = {
    P: 'Пешка',
    N: 'Конь',
    B: 'Слон',
    R: 'Ладья',
    Q: 'Ферзь',
    K: 'Король'
};

let pieceCounter = 1;
function createPiece(type, color, suit = null, squareColor = null) {
    return {
        id: `p_${pieceCounter++}`,
        type,
        color, // 'white' | 'black'
        suit,  // 'spades' | 'clubs' | 'hearts' | 'diamonds' | null
        squareColor, // 'light' | 'dark' | null (strictly for 'B')
        hasMoved: false
    };
}
const ALL_BISHOP_TOKENS = [
    { suit: 'spades', squareColor: 'light' },
    { suit: 'spades', squareColor: 'dark' },
    { suit: 'clubs', squareColor: 'light' },
    { suit: 'clubs', squareColor: 'dark' },
    { suit: 'hearts', squareColor: 'light' },
    { suit: 'hearts', squareColor: 'dark' },
    { suit: 'diamonds', squareColor: 'light' },
    { suit: 'diamonds', squareColor: 'dark' }
];
const DECK_PIECE_COUNTS = Object.freeze({
    P: 4,
    N: 2,
    B: 2,
    R: 2,
    Q: 1
});
const ALL_PIECE_TYPES = ['P', 'N', 'B', 'R', 'Q'];
const STARTING_HAND_SIZE = 7;

const ALL_SUIT_IDS = Object.keys(SUITS);

/**
 * Normalizes a custom game selection. Invalid or duplicate values are ignored.
 * Missing arrays fall back to the full standard set.
 */
function normalizeDeckSelection(config = null) {
    const rawSuits = config && Array.isArray(config.suits) ? config.suits : ALL_SUIT_IDS;
    const rawPieces = config && Array.isArray(config.pieces) ? config.pieces : ALL_PIECE_TYPES;
    const suits = [...new Set(rawSuits)].filter(suit => ALL_SUIT_IDS.includes(suit));
    const pieces = [...new Set(rawPieces)].filter(type => ALL_PIECE_TYPES.includes(type));
    return { suits, pieces };
}

/** Total number of cards produced by the selected suits and piece types. */
function getDeckCardCount(config = null) {
    const { suits, pieces } = normalizeDeckSelection(config);
    const perSuit = pieces.reduce((sum, type) => sum + DECK_PIECE_COUNTS[type], 0);
    return suits.length * perSuit;
}

/** Maximum bank size: every deck must still provide 14 starting pieces. */
function getMaxBankSize(config = null) {
    return Math.max(0, getDeckCardCount(config) - 2 * STARTING_HAND_SIZE);
}

/**
 * Minimum number of extra random cards needed to reach a 14-piece starting
 * deal. The actual top-up may add more when the deal is structurally
 * impossible, so this value is only a lower bound for the UI.
 */
function getStartingDealShortfall(config = null) {
    return Math.max(
        0,
        2 * STARTING_HAND_SIZE - getDeckCardCount(config)
    );
}
function getDefaultGameConfig() {
    const selection = normalizeDeckSelection();
    return {
        suits: [...selection.suits],
        pieces: [...selection.pieces],
        bankSize: getMaxBankSize(selection),
        hiddenBank: false
    };
}

/**
 * Normalizes a full game configuration, including the bank size. When no bank
 * size is supplied, the maximum possible value is used.
 */
function normalizeGameConfig(config = null) {
    const selection = normalizeDeckSelection(config);
    const maxBank = getMaxBankSize(selection);
    // A missing `bankSize` property means the default maximum bank. If the
    // property is present, it must be a finite number; otherwise a typo or a
    // wrong type would silently turn into the maximum bank (M22/B1).
    const hasBankSize = config != null &&
        Object.prototype.hasOwnProperty.call(config, 'bankSize');
    let bankSize = maxBank;
    if (hasBankSize) {
        const rawBank = config.bankSize;
        if (typeof rawBank !== 'number' || !Number.isFinite(rawBank)) {
            throw new Error('Размер банка должен быть числом.');
        }
        bankSize = Math.trunc(rawBank);
    }
    return {
        suits: [...selection.suits],
        pieces: [...selection.pieces],
        bankSize,
        hiddenBank: config != null && config.hiddenBank === true
    };
}

/**
 * Validates a configuration before a game is started. Throws a user-facing
 * error when the selection cannot produce a playable game.
 */
function validateGameConfig(config = null) {
    const normalized = normalizeGameConfig(config);
    if (normalized.suits.length === 0) {
        throw new Error('Выберите хотя бы одну масть.');
    }
    if (normalized.pieces.length === 0) {
        throw new Error('Выберите хотя бы один тип фигур.');
    }

    // A deck shorter than 14 cards is allowed: the missing pieces are topped
    // up randomly from the selected suits and types before the deal.
    const total = getDeckCardCount(normalized);
    const maxBank = Math.max(0, total - 2 * STARTING_HAND_SIZE);
    if (normalized.bankSize < 0 || normalized.bankSize > maxBank) {
        throw new Error(`Размер банка должен быть от 0 до ${maxBank}.`);
    }
    if (
        normalized.suits.length === 1 &&
        normalized.pieces.some(type => type === 'B' || type === 'R' || type === 'Q')
    ) {
        throw new Error(
            'С одной мастью нельзя использовать слонов, ладей или ферзей: ' +
            'на заполненных базовых горизонталях они всегда имеют доступное взятие. ' +
            'Добавьте ещё масти или оставьте только пешек и коней.'
        );
    }
    return normalized;
}

/**
 * Creates one random card from the selected suits and piece types, using the
 * same type weights as the standard deck. Bishops get a random square color.
 */
function createRandomSelectionCard(suits, pieces) {
    const suit = suits[Math.floor(Math.random() * suits.length)];
    const totalWeight = pieces.reduce(
        (sum, type) => sum + DECK_PIECE_COUNTS[type], 0
    );
    let roll = Math.random() * totalWeight;
    let type = pieces[pieces.length - 1];
    for (const candidate of pieces) {
        roll -= DECK_PIECE_COUNTS[candidate];
        if (roll < 0) { type = candidate; break; }
    }
    const card = { type, suit };
    if (type === 'B') {
        card.squareColor = Math.random() < 0.5 ? 'light' : 'dark';
    }
    return card;
}

/**
 * Tops up a custom deck so that a valid 14-piece starting deal can be formed.
 * The added cards use only the selected suits and piece types. Returns the
 * number of added cards. The standard 44-card selection is left untouched.
 */
function completeDeckForStartingDeal(deck, config = null) {
    const { suits, pieces } = normalizeDeckSelection(config);
    if (suits.length === 0 || pieces.length === 0) return 0;

    const isStandardSelection =
        suits.length === ALL_SUIT_IDS.length &&
        pieces.length === ALL_PIECE_TYPES.length;
    if (isStandardSelection && deck.length >= 2 * STARTING_HAND_SIZE) return 0;

    const initialLength = deck.length;

    // Every selected suit must be present in both hands.
    for (const suit of suits) {
        while (deck.filter(card => card.suit === suit).length < 2) {
            deck.push(createRandomSelectionCard([suit], pieces));
        }
    }

    // Both hands together need at least 14 cards.
    while (deck.length < 2 * STARTING_HAND_SIZE) {
        deck.push(createRandomSelectionCard(suits, pieces));
    }

    const canDeal = () => {
        try {
            dealPiecesFromDeck(deck.slice(), null, config);
            return true;
        } catch {
            return false;
        }
    };

    let guard = 0;
    while (!canDeal()) {
        if (++guard > 200) {
            throw new Error(
                'Не удалось подобрать добор фигур для выбранных настроек. ' +
                'Попробуйте изменить набор мастей или типов.'
            );
        }
        deck.push(createRandomSelectionCard(suits, pieces));
    }

    const added = deck.length - initialLength;
    if (added > 0) {
        // Added cards must not cluster at the start or the end of the bank.
        for (let i = deck.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [deck[i], deck[j]] = [deck[j], deck[i]];
        }
    }
    return added;
}

/**
 * Creates the deck for the selected suits and piece types.
 * Kings are never part of the deck. The standard card counts per suit are kept.
 * The deck is shuffled with Fisher-Yates.
 */
function createDeck(config = null) {
    const { suits, pieces } = normalizeDeckSelection(config);
    const deck = [];
    const has = (type) => pieces.includes(type);

    for (const suit of suits) {
        if (has('P')) {
            for (let i = 0; i < DECK_PIECE_COUNTS.P; i++) deck.push({ type: 'P', suit });
        }
        if (has('N')) {
            for (let i = 0; i < DECK_PIECE_COUNTS.N; i++) deck.push({ type: 'N', suit });
        }
        if (has('B')) {
            deck.push({ type: 'B', suit, squareColor: 'light' });
            deck.push({ type: 'B', suit, squareColor: 'dark' });
        }
        if (has('R')) {
            for (let i = 0; i < DECK_PIECE_COUNTS.R; i++) deck.push({ type: 'R', suit });
        }
        if (has('Q')) {
            for (let i = 0; i < DECK_PIECE_COUNTS.Q; i++) deck.push({ type: 'Q', suit });
        }
    }

    // Shuffle using Fisher-Yates
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    return deck;
}
const PIECE_VALUES_MAP = {
    P: 1,
    N: 3,
    B: 3,
    R: 5,
    Q: 9
};
const STARTING_POINTS_RANGE = { min: 7, max: 41 };

/**
 * Returns a random odd integer from 7 to 41.
 * Any sum of 7 pieces with odd values (1, 3, 5, 9) is strictly odd.
 */
function getRandomStartingPoints() {
    const oddSums = [];
    for (let s = STARTING_POINTS_RANGE.min; s <= STARTING_POINTS_RANGE.max; s += 2) {
        oddSums.push(s);
    }
    return oddSums[Math.floor(Math.random() * oddSums.length)];
}

// Cached type-only combinations for every selected piece set. A combination
// lists 7 piece types (repetitions allowed); suits are assigned later.
const comboCache = new Map();

function getCombosForTypes(pieceTypes) {
    const orderedTypes = ALL_PIECE_TYPES.filter(type => pieceTypes.includes(type));
    const key = orderedTypes.join('');
    if (comboCache.has(key)) return comboCache.get(key);

    const combos = [];
    const bySum = new Map();

    const collect = (start, remaining, sum, chosen) => {
        if (remaining === 0) {
            const combo = {
                types: [...chosen],
                counts: countPieceTypes(chosen),
                sum
            };
            combos.push(combo);
            if (!bySum.has(sum)) bySum.set(sum, []);
            bySum.get(sum).push(combo);
            return;
        }
        for (let i = start; i < orderedTypes.length; i++) {
            const type = orderedTypes[i];
            chosen.push(type);
            collect(i, remaining - 1, sum + PIECE_VALUES_MAP[type], chosen);
            chosen.pop();
        }
    };

    if (orderedTypes.length > 0) collect(0, STARTING_HAND_SIZE, 0, []);
    const result = { combos, bySum };
    comboCache.set(key, result);
    return result;
}

/** Fisher-Yates shuffle that returns a shuffled copy. */
function shuffledCopy(items) {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
}

// "BL"/"BD" are light- and dark-squared bishops; the order is scarcest-first,
// so queens and bishops consume their per-suit slots before the bulk pieces.
const CARD_CATEGORIES = ['Q', 'BL', 'BD', 'R', 'N', 'P'];

/**
 * Counts piece types in a type-only combination (as produced by genCombos).
 */
function countPieceTypes(combo) {
    const counts = { P: 0, N: 0, B: 0, R: 0, Q: 0 };
    for (const type of combo) counts[type]++;
    return counts;
}

/**
 * Expands type counts plus bishop color counts into a scarce-first category list.
 * Bishops are split into BL (light) and BD (dark) so square colors stay legal.
 */
function expandCategories(requirements) {
    const categories = [];
    for (const category of CARD_CATEGORIES) {
        const count = requirements[category] || 0;
        for (let i = 0; i < count; i++) categories.push(category);
    }
    return categories;
}

/**
 * Enumerates legal bishop color splits for the two hands.
 * White base rank has 4 light / 3 dark squares, black base rank 3 light / 4 dark.
 * The `totalLight`/`totalDark` limits are taken from the real deck, so topped-up
 * decks with extra bishops are handled correctly.
 */
function getBishopDistributions(bishopsWhite, bishopsBlack, totalLight = 4, totalDark = 4) {
    const distributions = [];
    for (let lW = Math.max(0, bishopsWhite - 3); lW <= Math.min(bishopsWhite, 4); lW++) {
        const dW = bishopsWhite - lW;
        for (let lB = Math.max(0, bishopsBlack - 4); lB <= Math.min(bishopsBlack, 3); lB++) {
            const dB = bishopsBlack - lB;
            if (lW + lB <= totalLight && dW + dB <= totalDark) {
                distributions.push({ lW, dW, lB, dB });
            }
        }
    }
    return distributions;
}

/**
 * Backtracking search that assigns a suit to every card of both hands.
 *
 * Guarantees:
 * - each hand gets exactly 7 cards and covers every selected suit;
 * - per-suit supplies come from the real deck (so topped-up duplicates work);
 * - when `requireSuitBalance` is set, every suit appears at most 7 times
 *   across both hands. The kings occupy one file, so the remaining 7 files
 *   must each hold a white and a black piece; a suit with 8+ pieces would
 *   force two same-suit pieces into one file, which is exactly what rooks and
 *   queens can capture. This condition is necessary and sufficient for such a
 *   pairing (Hall's theorem on the suit-conflict graph);
 * - the search is exhaustive (suits are tried in random order at every step), so
 *   `null` means the pair of combinations is genuinely impossible and the caller
 *   can safely try the next pair.
 *
 * `capacity` is mutated during the search and restored on backtracking.
 *
 * Returns { itemsWhite, suitsWhite, itemsBlack, suitsBlack } or null.
 */
function assignSuitsToBothHands(
    requirementsWhite,
    requirementsBlack,
    suits,
    capacity,
    requireSuitBalance = false
) {
    const itemsWhite = expandCategories(requirementsWhite);
    const itemsBlack = expandCategories(requirementsBlack);
    if (itemsWhite.length !== 7 || itemsBlack.length !== 7) return null;

    const suitsWhite = new Array(7);
    const suitsBlack = new Array(7);
    const suitBit = {};
    const suitIndex = {};
    suits.forEach((suit, index) => {
        suitBit[suit] = 1 << index;
        suitIndex[suit] = index;
    });
    const ALL_SUITS = (1 << suits.length) - 1;
    const suitTotals = new Array(suits.length).fill(0);

    const canUseSuit = (suit) => !requireSuitBalance ||
        suitTotals[suitIndex[suit]] < STARTING_HAND_SIZE;

    const countBits = (mask) => {
        let count = 0;
        for (let m = mask; m; m >>= 1) count += m & 1;
        return count;
    };

    const placeBlack = (index, mask) => {
        if (index === itemsBlack.length) return mask === ALL_SUITS;
        const category = itemsBlack[index];
        const slotsLeft = itemsBlack.length - index - 1;

        for (const suit of shuffledCopy(suits)) {
            if (capacity[suit][category] === 0) continue;
            if (!canUseSuit(suit)) continue;
            const nextMask = mask | suitBit[suit];
            if (suits.length - countBits(nextMask) > slotsLeft) continue;

            capacity[suit][category]--;
            suitTotals[suitIndex[suit]]++;
            suitsBlack[index] = suit;
            if (placeBlack(index + 1, nextMask)) return true;
            suitTotals[suitIndex[suit]]--;
            capacity[suit][category]++;
        }
        return false;
    };

    const placeWhite = (index, mask) => {
        if (index === itemsWhite.length) return placeBlack(0, 0);
        const category = itemsWhite[index];
        const slotsLeft = itemsWhite.length - index - 1;

        for (const suit of shuffledCopy(suits)) {
            if (capacity[suit][category] === 0) continue;
            if (!canUseSuit(suit)) continue;
            const nextMask = mask | suitBit[suit];
            if (suits.length - countBits(nextMask) > slotsLeft) continue;

            capacity[suit][category]--;
            suitTotals[suitIndex[suit]]++;
            suitsWhite[index] = suit;
            if (placeWhite(index + 1, nextMask)) return true;
            suitTotals[suitIndex[suit]]--;
            capacity[suit][category]++;
        }
        return false;
    };

    if (!placeWhite(0, 0)) return null;
    return { itemsWhite, suitsWhite, itemsBlack, suitsBlack };
}

/**
 * Deals 7 suited pieces for White and 7 for Black from the selected deck.
 * Guaranteed:
 * - Equal sums for White and Black
 * - Every hand contains at least one piece of each selected suit
 * - Dealt cards are removed from the deck; the remaining cards stay shuffled
 * - Cards are taken from the real deck, so topped-up duplicates are allowed
 * - Bishop squareColor constraints match board geometry
 * - For custom decks with rooks/queens, each suit is spread over at most 7
 *   pieces so the 7 free files can be paired without same-suit columns
 *
 * The caller may pass the game configuration explicitly. When it is omitted,
 * the suits and piece types are inferred from the deck itself.
 */
function dealPiecesFromDeck(deck, targetSum = null, config = null) {
    const selection = config
        ? normalizeDeckSelection(config)
        : {
            suits: [...new Set(deck.filter(card => card && card.suit).map(card => card.suit))],
            pieces: [...new Set(deck.filter(card => card && card.type).map(card => card.type))]
        };

    // Only consider cards actually present in this deck.
    const suits = selection.suits.filter(suit => deck.some(card => card && card.suit === suit));
    const pieceTypes = selection.pieces.filter(type =>
        ALL_PIECE_TYPES.includes(type) && deck.some(card => card && card.type === type)
    );

    const impossibleMessage = 'С выбранным составом колоды невозможно сформировать две равные стартовые руки. Попробуйте изменить набор мастей или фигур.';

    if (deck.length < 2 * STARTING_HAND_SIZE) {
        throw new Error(impossibleMessage);
    }
    if (suits.length === 0 || pieceTypes.length === 0 || suits.length > STARTING_HAND_SIZE) {
        throw new Error(impossibleMessage);
    }

    // Each hand needs at least one card of every selected suit.
    for (const suit of suits) {
        if (deck.filter(card => card && card.suit === suit).length < 2) {
            throw new Error(impossibleMessage);
        }
    }

    // The standard 44-card selection keeps its historical behaviour: mixed
    // deals can still be placed when one suit has 8+ pieces, because the
    // forced same-suit file pair may consist of pawns/knights, which cannot
    // capture along a file. Custom decks with rooks or queens need a strict
    // balance: every suit must fit into the 7 files left by the kings.
    const isStandardSelection =
        suits.length === ALL_SUIT_IDS.length &&
        pieceTypes.length === ALL_PIECE_TYPES.length;
    const requireSuitBalance = !isStandardSelection &&
        (pieceTypes.includes('R') || pieceTypes.includes('Q'));

    // Supply limits are derived from the real deck, not from the standard
    // per-suit counts: a topped-up deck may legitimately contain duplicates.
    const capacity = {};
    for (const suit of suits) {
        capacity[suit] = { P: 0, N: 0, B: 0, R: 0, Q: 0, BL: 0, BD: 0 };
    }
    for (const card of deck) {
        if (!card || !capacity[card.suit]) continue;
        if (card.type === 'B') {
            capacity[card.suit][card.squareColor === 'light' ? 'BL' : 'BD']++;
        } else if (capacity[card.suit][card.type] !== undefined) {
            capacity[card.suit][card.type]++;
        }
    }
    const totalLightBishops = suits.reduce((n, s) => n + capacity[s].BL, 0);
    const totalDarkBishops = suits.reduce((n, s) => n + capacity[s].BD, 0);

    const deckTypeCounts = {};
    for (const type of ALL_PIECE_TYPES) deckTypeCounts[type] = 0;
    for (const card of deck) {
        if (card && deckTypeCounts[card.type] !== undefined) deckTypeCounts[card.type]++;
    }

    const { bySum } = getCombosForTypes(pieceTypes);

    // Group the real deck by category so a solved suit assignment can draw
    // concrete cards without ever duplicating one.
    const cardsByCategory = new Map();
    for (const card of deck) {
        const key = card.type === 'B'
            ? `B|${card.suit}|${card.squareColor}`
            : `${card.type}|${card.suit}`;
        if (!cardsByCategory.has(key)) cardsByCategory.set(key, []);
        cardsByCategory.get(key).push(card);
    }

    let candidateSums;
    if (targetSum !== null && targetSum !== undefined) {
        const requested = Math.trunc(Number(targetSum));
        if (Number.isFinite(requested)) {
            // Custom decks can reach sums outside the standard 7-41 range
            // (for example rooks+queens reach 51). Pick the achievable sum
            // closest to the request instead of clamping it. An exact match
            // keeps redeals stable when the first deal locked its sum.
            let nearest = null;
            for (const sum of bySum.keys()) {
                if (nearest === null) {
                    nearest = sum;
                    continue;
                }
                const distance = Math.abs(sum - requested);
                const bestDistance = Math.abs(nearest - requested);
                // On a tie prefer the higher sum so even standard requests
                // round up exactly as before (40 -> 41).
                if (distance < bestDistance ||
                    (distance === bestDistance && sum > nearest)) {
                    nearest = sum;
                }
            }
            candidateSums = nearest === null ? [] : [nearest];
        } else {
            // A non-numeric target behaves like an omitted one.
            candidateSums = shuffledCopy([...bySum.keys()]);
        }
    } else {
        // Try feasible sums in random order so custom decks keep the deal random.
        candidateSums = shuffledCopy([...bySum.keys()]);
    }

    for (const sum of candidateSums) {
        const validCombos = bySum.get(sum);
        if (!validCombos || validCombos.length === 0) continue;

        const shuffledWhite = shuffledCopy(validCombos);
        const shuffledBlack = shuffledCopy(validCombos);

        for (const comboWhite of shuffledWhite) {
            const countW = comboWhite.counts;
            for (const comboBlack of shuffledBlack) {
                const countB = comboBlack.counts;

                let possible = true;
                for (const t of ALL_PIECE_TYPES) {
                    if (countW[t] + countB[t] > deckTypeCounts[t]) {
                        possible = false;
                        break;
                    }
                }
                if (!possible) continue;

                const distributions = shuffledCopy(
                    getBishopDistributions(
                        countW.B,
                        countB.B,
                        totalLightBishops,
                        totalDarkBishops
                    )
                );

                for (const dist of distributions) {
                    const reqW = {
                        P: countW.P, N: countW.N, R: countW.R, Q: countW.Q,
                        BL: dist.lW, BD: dist.dW
                    };
                    const reqB = {
                        P: countB.P, N: countB.N, R: countB.R, Q: countB.Q,
                        BL: dist.lB, BD: dist.dB
                    };

                    const assignment = assignSuitsToBothHands(
                        reqW, reqB, suits, capacity, requireSuitBalance
                    );
                    if (!assignment) continue;

                    const chosenCards = new Set();
                    const takeCard = (item, suit) => {
                        const key = item === 'BL'
                            ? `B|${suit}|light`
                            : (item === 'BD' ? `B|${suit}|dark` : `${item}|${suit}`);
                        const pile = cardsByCategory.get(key);
                        if (!pile || pile.length === 0) {
                            throw new Error(`Deck has no ${key} card left for target sum ${sum}`);
                        }
                        const card = pile.pop();
                        chosenCards.add(card);
                        return card;
                    };

                    const whiteCards = assignment.itemsWhite.map(
                        (item, i) => takeCard(item, assignment.suitsWhite[i])
                    );
                    const blackCards = assignment.itemsBlack.map(
                        (item, i) => takeCard(item, assignment.suitsBlack[i])
                    );

                    // Remaining cards form the remaining deck
                    const remainingDeck = deck.filter(card => !chosenCards.has(card));
                    for (let i = remainingDeck.length - 1; i > 0; i--) {
                        const j = Math.floor(Math.random() * (i + 1));
                        [remainingDeck[i], remainingDeck[j]] = [remainingDeck[j], remainingDeck[i]];
                    }

                    deck.length = 0;
                    deck.push(...remainingDeck);

                    const whitePieces = whiteCards.map(c =>
                        createPiece(c.type, 'white', c.suit, c.squareColor || null)
                    );
                    const blackPieces = blackCards.map(c =>
                        createPiece(c.type, 'black', c.suit, c.squareColor || null)
                    );

                    return { targetSum: sum, whitePieces, blackPieces };
                }
            }
        }
    }

    throw new Error(impossibleMessage);
}

// Crisp Vector SVGs for chess pieces.
//
// The geometry of each piece is defined once (PIECE_GEOMETRY) and reused for
// both colors, so a white and a black piece can never drift apart: only the
// fill/stroke colors change. The knight's eye and nostril use the special
// __CONTRAST__ token, which is replaced with the stroke color (the color
// opposite to the body fill).
const PIECE_STROKE = '#1c1917';
const PIECE_LIGHT = '#fff';

const PIECE_GEOMETRY = {
    K: `<path d="M22.5 11.63V6M20 8h5"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V23.5C20 16 10.5 13 6.5 19.5c-3 6 5.5 10.5 5.5 10.5v7z"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/>`,
    // Five crown points, each topped by a ball touching its tip. Coordinates
    // are mirror-symmetric around x = 22.5.
    Q: `<circle cx="6" cy="12" r="2"/><circle cx="14" cy="8.5" r="2"/><circle cx="22.5" cy="7.5" r="2"/><circle cx="31" cy="8.5" r="2"/><circle cx="39" cy="12" r="2"/><path stroke-linecap="butt" d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V10.5l-5.5 14-3-15-3 15-5.5-14V25L7 14z"/><path stroke-linecap="butt" d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path fill="none" d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0"/>`,
    // The crenellated top is connected to the tapered body by two shoulders.
    R: `<path stroke-linecap="butt" d="M9 39h27v-3H9zm3-3v-4h21v4zm-1-22V9h4v2h5V9h5v2h5V9h4v5"/><path d="M34 14l-3 3H14l-3-3"/><path stroke-linecap="butt" stroke-linejoin="miter" d="M31 17v12.5H14V17"/><path d="M31 29.5l1.5 2.5h-20l1.5-2.5"/><path fill="none" stroke-linejoin="miter" d="M11 14h23"/>`,
    B: `<path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.46 3-2 3-2zM15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2zM25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z"/><path d="M17.5 26h10M15 30h15m-7.5-14.5v5m-3-2.5h6"/>`,
    // The mane path ends exactly at the silhouette start (22,10), so the head
    // is a continuous part of the body with no gap.
    N: `<path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"/><circle cx="15.5" cy="15" r="1.25" fill="__CONTRAST__" stroke="none"/><circle cx="10" cy="24" r="0.75" fill="__CONTRAST__" stroke="none"/>`,
    P: `<path d="M22 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-2.78-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"/>`
};

function buildPieceSvg(type, fill, stroke) {
    const geometry = PIECE_GEOMETRY[type].replace(/__CONTRAST__/g, stroke);
    return `<svg viewBox="0 0 45 45"><g fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${geometry}</g></svg>`;
}
const PIECE_SVGS = {
    white: Object.fromEntries(
        Object.keys(PIECE_GEOMETRY).map(type => [type, buildPieceSvg(type, PIECE_LIGHT, PIECE_STROKE)])
    ),
    black: Object.fromEntries(
        Object.keys(PIECE_GEOMETRY).map(type => [type, buildPieceSvg(type, PIECE_STROKE, PIECE_LIGHT)])
    )
};

/**
 * Render HTML for a piece, including SVG and Suit Badge
 */
function renderPieceElement(piece) {
    const el = document.createElement('div');
    const isKing = piece.type === 'K';
    el.className = `chess-piece ${piece.color}-piece${piece.suit ? ' has-suit' : ''}${isKing ? ' is-king' : ''}`;
    el.dataset.id = piece.id;

    const svgContainer = document.createElement('div');
    svgContainer.className = 'piece-svg';
    svgContainer.innerHTML = PIECE_SVGS[piece.color][piece.type];
    el.appendChild(svgContainer);

    let bishopDesc = '';
    if (piece.type === 'B' && piece.squareColor) {
        bishopDesc = piece.squareColor === 'light' ? ' (белопольный)' : ' (чернопольный)';
    }

    if (piece.suit && SUITS[piece.suit]) {
        const suitInfo = SUITS[piece.suit];
        const badge = document.createElement('div');
        badge.className = `suit-badge ${suitInfo.badgeClass}`;
        badge.textContent = suitInfo.symbol;
        badge.title = `${PIECE_NAMES[piece.type]}${bishopDesc} (${suitInfo.name})`;
        el.appendChild(badge);
    } else if (isKing) {
        const crown = document.createElement('div');
        crown.className = 'king-crown-badge';
        crown.innerHTML = '★';
        crown.title = 'Король (любая масть)';
        el.appendChild(crown);
    } else {
        // A suitless piece (after the suit reset) gets a neutral empty badge.
        const badge = document.createElement('div');
        badge.className = 'suit-badge suit-none';
        badge.title = `${PIECE_NAMES[piece.type]}${bishopDesc} (без масти)`;
        el.appendChild(badge);
    }

    return el;
}

/**
 * Chess Durak - Board representation and coordinate helpers
 */
function shuffleInPlace(items) {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}
class Board {
    constructor() {
        // 8x8 grid, 0=Rank 8 (Black side), 7=Rank 1 (White side)
        this.grid = Array(8).fill(null).map(() => Array(8).fill(null));
    }

    static toNotation(r, c) {
        const file = String.fromCharCode('a'.charCodeAt(0) + c);
        const rank = 8 - r;
        return `${file}${rank}`;
    }

    static fromNotation(notation) {
        if (!notation || notation.length < 2) return null;
        const file = notation[0].toLowerCase();
        const rank = parseInt(notation[1], 10);
        const c = file.charCodeAt(0) - 'a'.charCodeAt(0);
        const r = 8 - rank;
        if (r >= 0 && r < 8 && c >= 0 && c < 8) {
            return { r, c };
        }
        return null;
    }

    isInBounds(r, c) {
        return r >= 0 && r < 8 && c >= 0 && c < 8;
    }

    getPiece(r, c) {
        if (!this.isInBounds(r, c)) return null;
        return this.grid[r][c];
    }

    setPiece(r, c, piece) {
        if (this.isInBounds(r, c)) {
            this.grid[r][c] = piece;
        }
    }

    removePiece(r, c) {
        if (this.isInBounds(r, c)) {
            const piece = this.grid[r][c];
            this.grid[r][c] = null;
            return piece;
        }
        return null;
    }

    findKing(color) {
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const piece = this.grid[r][c];
                if (piece && piece.type === 'K' && piece.color === color) {
                    return { r, c };
                }
            }
        }
        return null;
    }

    clone() {
        const newBoard = new Board();
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.grid[r][c];
                if (p) {
                    newBoard.grid[r][c] = { ...p };
                }
            }
        }
        return newBoard;
    }

    /**
     * Set up the initial Chess Durak starting board:
     * - Random target value chosen from the achievable odd sums
     * - White King at e1 (7, 4), Black King at e8 (0, 4)
     * - 7 pieces dealt directly from the selected deck to White summing to targetSum
     * - 7 pieces dealt directly from the selected deck to Black summing to targetSum
     * - Remaining cards stay in the deck for the bank
     *
     * The pieces are rearranged on the base ranks until isPlacementValid(this)
     * accepts the position. Up to 10 redeals and 2000 layouts per deal are tried.
     * A random starting sum is locked after the first deal, so replacing the
     * columns never changes the starting points.
     *
     * Returns targetSum.
     */
    setupInitialPosition(deck, targetSum = null, config = null, isPlacementValid = null) {
        completeDeckForStartingDeal(deck, config);
        const originalDeck = [...deck];
        let effectiveTargetSum = targetSum;
        let finalSum = null;

        // Helper to place 7 pieces on base rank strictly matching bishop square colors
        const placeRankPieces = (row, pieces, isWhite) => {
            // White row 7: light squares are [1, 3, 5, 7], dark squares are [0, 2, 6]
            // Black row 0: light squares are [0, 2, 6], dark squares are [1, 3, 5, 7]
            const lightCols = isWhite ? [1, 3, 5, 7] : [0, 2, 6];
            const darkCols = isWhite ? [0, 2, 6] : [1, 3, 5, 7];

            const availLight = shuffleInPlace([...lightCols]);
            const availDark = shuffleInPlace([...darkCols]);

            const lightBishops = pieces.filter(p => p.type === 'B' && p.squareColor === 'light');
            const darkBishops = pieces.filter(p => p.type === 'B' && p.squareColor === 'dark');
            const otherPieces = pieces.filter(p => p.type !== 'B');

            for (const b of lightBishops) {
                const col = availLight.pop();
                this.setPiece(row, col, b);
            }
            for (const b of darkBishops) {
                const col = availDark.pop();
                this.setPiece(row, col, b);
            }

            const remainingCols = shuffleInPlace([...availLight, ...availDark]);
            for (const p of otherPieces) {
                const col = remainingCols.pop();
                this.setPiece(row, col, p);
            }
        };

        for (let dealAttempt = 0; dealAttempt < 10; dealAttempt++) {
            // Restore the untouched deck before every redeal
            deck.length = 0;
            deck.push(...originalDeck);

            const dealResult = dealPiecesFromDeck(deck, effectiveTargetSum, config);
            const { targetSum: dealtSum, whitePieces, blackPieces } = dealResult;
            finalSum = dealtSum;

            // Lock the random starting sum after the first deal
            if (effectiveTargetSum === null || effectiveTargetSum === undefined) {
                effectiveTargetSum = dealtSum;
            }

            // Kings are identical across all layouts of this deal
            const whiteKing = createPiece('K', 'white', null);
            const blackKing = createPiece('K', 'black', null);

            for (let placementAttempt = 0; placementAttempt < 2000; placementAttempt++) {
                // Clear the board and place the kings
                this.grid = Array(8).fill(null).map(() => Array(8).fill(null));
                this.setPiece(7, 4, whiteKing);
                this.setPiece(0, 4, blackKing);

                // Lay out both starting hands on their base ranks
                placeRankPieces(7, whitePieces, true);
                placeRankPieces(0, blackPieces, false);

                if (typeof isPlacementValid !== 'function' || isPlacementValid(this)) {
                    return finalSum;
                }
            }
        }

        throw new Error('Не удалось раздать фигуры без доступных взятий. Попробуйте изменить состав колоды.');
    }

    /**
     * Get all empty columns on a given base row
     */
    getEmptyBaseCols(row) {
        const emptyCols = [];
        for (let c = 0; c < 8; c++) {
            if (this.grid[row][c] === null) {
                emptyCols.push(c);
            }
        }
        return emptyCols;
    }
}

/**
 * Chess Durak - Core Rules, Move Validation, Suit Captures, Bank Spawning & Reserves
 */
// Direction tables are shared constants: isSquareAttackedBy() and
// getPseudoLegalMoves() run millions of times per search, so allocating these
// arrays on each call showed up as a measurable part of the node cost.
const KNIGHT_OFFSETS = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1]
];
const KING_OFFSETS = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1], [0, 1],
    [1, -1], [1, 0], [1, 1]
];
const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];

/**
 * The suit-matching capture rule shared by move generation and validation.
 * Hoisted out of getPseudoLegalMoves() to avoid a closure allocation on every
 * call of that hot function.
 */
function canCapturePiece(attackerColor, attackerType, attackerSuit, targetPiece) {
    if (!targetPiece || targetPiece.color === attackerColor) return false;
    // King can be attacked by any piece ("Любая фигура может дать шах королю")
    if (targetPiece.type === 'K') return true;
    // King attacker has no suit -> King can capture any enemy piece!
    if (attackerType === 'K') return true;
    // After the suit reset every board piece is suitless: any piece may
    // capture any enemy piece regardless of its (now absent) suit.
    if (attackerSuit === null && targetPiece.suit === null) return true;
    // Otherwise, must match suit!
    return targetPiece.suit === attackerSuit;
}

// Scratch buffers for getPseudoLegalMoves(): avoids allocating three arrays per
// call while move generation runs for every piece at every node.
const PSEUDO_SCRATCH_R = new Int32Array(64);
const PSEUDO_SCRATCH_C = new Int32Array(64);
const PSEUDO_SCRATCH_CAP = new Uint8Array(64);
class GameRules {
    /**
     * Check if a square (targetR, targetC) is geometrically attacked by pieces of attackerColor
     */
    static isSquareAttackedBy(board, targetR, targetC, attackerColor) {
        const grid = board.grid;

        // 1. Check enemy Pawns
        const pawnDir = attackerColor === 'white' ? 1 : -1; // Where attacker pawn must be to attack
        const pawnSourceR = targetR + pawnDir;
        if (pawnSourceR >= 0 && pawnSourceR < 8) {
            const left = targetC - 1;
            if (left >= 0) {
                const p = grid[pawnSourceR][left];
                if (p && p.color === attackerColor && p.type === 'P') return true;
            }
            const right = targetC + 1;
            if (right < 8) {
                const p = grid[pawnSourceR][right];
                if (p && p.color === attackerColor && p.type === 'P') return true;
            }
        }

        // 2. Check enemy Knights
        for (let i = 0; i < KNIGHT_OFFSETS.length; i++) {
            const nr = targetR + KNIGHT_OFFSETS[i][0];
            const nc = targetC + KNIGHT_OFFSETS[i][1];
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
                const p = grid[nr][nc];
                if (p && p.color === attackerColor && p.type === 'N') return true;
            }
        }

        // 3. Check enemy King
        for (let i = 0; i < KING_OFFSETS.length; i++) {
            const kr = targetR + KING_OFFSETS[i][0];
            const kc = targetC + KING_OFFSETS[i][1];
            if (kr >= 0 && kr < 8 && kc >= 0 && kc < 8) {
                const p = grid[kr][kc];
                if (p && p.color === attackerColor && p.type === 'K') return true;
            }
        }

        // 4. Check straight rays (Rook & Queen)
        for (let i = 0; i < ROOK_DIRS.length; i++) {
            const dr = ROOK_DIRS[i][0];
            const dc = ROOK_DIRS[i][1];
            let r = targetR + dr;
            let c = targetC + dc;
            while (r >= 0 && r < 8 && c >= 0 && c < 8) {
                const p = grid[r][c];
                if (p) {
                    if (p.color === attackerColor && (p.type === 'R' || p.type === 'Q')) {
                        return true;
                    }
                    break; // Blocked by any piece
                }
                r += dr;
                c += dc;
            }
        }

        // 5. Check diagonal rays (Bishop & Queen)
        for (let i = 0; i < BISHOP_DIRS.length; i++) {
            const dr = BISHOP_DIRS[i][0];
            const dc = BISHOP_DIRS[i][1];
            let r = targetR + dr;
            let c = targetC + dc;
            while (r >= 0 && r < 8 && c >= 0 && c < 8) {
                const p = grid[r][c];
                if (p) {
                    if (p.color === attackerColor && (p.type === 'B' || p.type === 'Q')) {
                        return true;
                    }
                    break; // Blocked by any piece
                }
                r += dr;
                c += dc;
            }
        }

        return false;
    }

    /**
     * Check if a player's King is in check
     */
    static isKingInCheck(board, color) {
        const kingPos = board.findKing(color);
        if (!kingPos) return false;
        const opponentColor = color === 'white' ? 'black' : 'white';
        return this.isSquareAttackedBy(board, kingPos.r, kingPos.c, opponentColor);
    }

    /**
     * Fill preallocated buffers with every pseudo-legal move of a piece.
     * Returns the number of moves written. This is the single implementation
     * of move geometry: the array builder, the visitor and the evaluation
     * threat scan all go through it, so they cannot diverge.
     *
     * `outR`, `outC` and `outCap` must have room for a whole board (64).
     * Moves are written in the same order as the original array builder, which
     * keeps move ordering and therefore the search deterministic.
     */
    static fillPseudoLegalMoves(board, r, c, outR, outC, outCap) {
        const grid = board.grid;
        const piece = (r >= 0 && r < 8 && c >= 0 && c < 8) ? grid[r][c] : null;
        if (!piece) return 0;

        const color = piece.color;
        const type = piece.type;
        const suit = piece.suit;
        let n = 0;

        // 1. PAWN
        if (type === 'P') {
            const dir = color === 'white' ? -1 : 1;

            // Forward 1
            const nextR = r + dir;
            if (nextR >= 0 && nextR < 8 && grid[nextR][c] === null) {
                outR[n] = nextR;
                outC[n] = c;
                outCap[n] = 0;
                n++;

                // Forward 2 from starting rank ONLY if piece has not moved yet
                const isPawnStart = !piece.hasMoved && (
                    (color === 'white' && (r === 6 || r === 7)) ||
                    (color === 'black' && (r === 1 || r === 0))
                );
                const next2R = r + 2 * dir;
                if (isPawnStart && next2R >= 0 && next2R < 8 && grid[next2R][c] === null) {
                    outR[n] = next2R;
                    outC[n] = c;
                    outCap[n] = 0;
                    n++;
                }
            }

            // Diagonal captures
            for (let k = -1; k <= 1; k += 2) {
                const capC = c + k;
                if (nextR >= 0 && nextR < 8 && capC >= 0 && capC < 8) {
                    const target = grid[nextR][capC];
                    if (target && canCapturePiece(color, type, suit, target)) {
                        outR[n] = nextR;
                        outC[n] = capC;
                        outCap[n] = 1;
                        n++;
                    }
                }
            }
        }

        // 2. KNIGHT
        else if (type === 'N') {
            for (let i = 0; i < KNIGHT_OFFSETS.length; i++) {
                const tr = r + KNIGHT_OFFSETS[i][0];
                const tc = c + KNIGHT_OFFSETS[i][1];
                if (tr >= 0 && tr < 8 && tc >= 0 && tc < 8) {
                    const target = grid[tr][tc];
                    if (target === null) {
                        outR[n] = tr;
                        outC[n] = tc;
                        outCap[n] = 0;
                        n++;
                    } else if (canCapturePiece(color, type, suit, target)) {
                        outR[n] = tr;
                        outC[n] = tc;
                        outCap[n] = 1;
                        n++;
                    }
                }
            }
        }

        // 3. BISHOP, ROOK, QUEEN
        else if (type === 'B' || type === 'R' || type === 'Q') {
            const dirs = type === 'B' ? BISHOP_DIRS : type === 'R' ? ROOK_DIRS : QUEEN_DIRS;

            for (let i = 0; i < dirs.length; i++) {
                const dr = dirs[i][0];
                const dc = dirs[i][1];
                let tr = r + dr;
                let tc = c + dc;
                while (tr >= 0 && tr < 8 && tc >= 0 && tc < 8) {
                    const target = grid[tr][tc];
                    if (target === null) {
                        outR[n] = tr;
                        outC[n] = tc;
                        outCap[n] = 0;
                        n++;
                    } else {
                        if (canCapturePiece(color, type, suit, target)) {
                            outR[n] = tr;
                            outC[n] = tc;
                            outCap[n] = 1;
                            n++;
                        }
                        // Stop raycast when hitting any piece
                        break;
                    }
                    tr += dr;
                    tc += dc;
                }
            }
        }

        // 4. KING
        else if (type === 'K') {
            for (let i = 0; i < KING_OFFSETS.length; i++) {
                const tr = r + KING_OFFSETS[i][0];
                const tc = c + KING_OFFSETS[i][1];
                if (tr >= 0 && tr < 8 && tc >= 0 && tc < 8) {
                    const target = grid[tr][tc];
                    if (target === null) {
                        outR[n] = tr;
                        outC[n] = tc;
                        outCap[n] = 0;
                        n++;
                    } else if (canCapturePiece(color, type, suit, target)) {
                        outR[n] = tr;
                        outC[n] = tc;
                        outCap[n] = 1;
                        n++;
                    }
                }
            }
        }

        return n;
    }

    /**
     * Generate pseudo-legal moves for a piece at (r, c)
     * Enforces the Suit-Matching Capture Rule!
     */
    static getPseudoLegalMoves(board, r, c) {
        // Shared scratch is safe here: the buffer is filled and fully
        // materialized into fresh objects before this function returns, and no
        // callback runs in between, so there is no re-entrancy.
        const outR = PSEUDO_SCRATCH_R;
        const outC = PSEUDO_SCRATCH_C;
        const outCap = PSEUDO_SCRATCH_CAP;
        const n = this.fillPseudoLegalMoves(board, r, c, outR, outC, outCap);
        const moves = new Array(n);
        for (let i = 0; i < n; i++) {
            moves[i] = outCap[i] === 1
                ? { r: outR[i], c: outC[i], isCapture: true }
                : { r: outR[i], c: outC[i] };
        }
        return moves;
    }

    /**
     * Get strictly legal moves for piece at (r, c) (filters moves that leave king in check)
     */
    static getLegalMoves(board, r, c) {
        const grid = board.grid;
        const piece = (r >= 0 && r < 8 && c >= 0 && c < 8) ? grid[r][c] : null;
        if (!piece) return [];

        const pseudoMoves = this.getPseudoLegalMoves(board, r, c);
        const legalMoves = [];
        const color = piece.color;
        const opponentColor = color === 'white' ? 'black' : 'white';
        const isKing = piece.type === 'K';

        // The king cannot move during this loop unless the tested piece IS the
        // king, so its square is looked up once instead of rescanning the board
        // for every candidate move.
        const kingPos = isKing ? null : board.findKing(color);

        // Simulate every move with make/undo on the same board instead of
        // cloning it. hasMoved is irrelevant for the check test, so it is
        // deliberately left untouched.
        for (const move of pseudoMoves) {
            const captured = grid[move.r][move.c];
            grid[r][c] = null;
            grid[move.r][move.c] = piece;

            let safe;
            if (isKing) {
                safe = !this.isSquareAttackedBy(board, move.r, move.c, opponentColor);
            } else if (kingPos) {
                safe = !this.isSquareAttackedBy(board, kingPos.r, kingPos.c, opponentColor);
            } else {
                safe = !this.isKingInCheck(board, color);
            }

            grid[move.r][move.c] = captured || null;
            grid[r][c] = piece;

            if (safe) {
                legalMoves.push(move);
            }
        }

        return legalMoves;
    }

    /**
     * Get all legal moves for a given player
     */
    static getAllLegalMoves(board, color) {
        const allMoves = [];
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const piece = board.getPiece(r, c);
                if (piece && piece.color === color) {
                    const moves = this.getLegalMoves(board, r, c);
                    for (const m of moves) {
                        allMoves.push({
                            from: { r, c },
                            to: { r: m.r, c: m.c },
                            piece,
                            isCapture: m.isCapture
                        });
                    }
                }
            }
        }
        return allMoves;
    }

    /**
     * True when at least one piece of either color has a legal capture.
     * Used to validate the starting placement.
     */
    static hasAnyCapture(board) {
        for (const color of ['white', 'black']) {
            if (this.getAllLegalMoves(board, color).some(m => m.isCapture)) return true;
        }
        return false;
    }
}

/**
 * Deterministic RNG used for base-rank spawn columns. It can be cloned so a
 * simulation starts from exactly the same random sequence as the real engine.
 */
class SeededRng {
    constructor(seed = 1) {
        this.state = seed >>> 0;
    }

    next() {
        // mulberry32
        let t = this.state += 0x6D2B79F5;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    clone() {
        const r = new SeededRng(0);
        r.state = this.state;
        return r;
    }
}

/**
 * Pure helpers for bank-next-card prediction. They read only state fields
 * (deck, board, reserves, delayedSpawns, suitsReset, gameConfig), so they work
 * both for a live GameState and for a raw compact review snapshot without
 * engine methods.
 */
function collectBankActiveSuits(state) {
    const configSuits = state && state.gameConfig && state.gameConfig.suits;
    if (Array.isArray(configSuits) && configSuits.length > 0) {
        return [...configSuits];
    }
    return Object.keys(SUITS);
}

function collectBankPresentSuits(state, color) {
    const suits = new Set();
    const board = state && state.board;
    const grid = board && Array.isArray(board.grid) ? board.grid : null;
    for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
            let piece = null;
            if (grid && grid[r]) {
                piece = grid[r][c];
            } else if (board && typeof board.getPiece === 'function') {
                piece = board.getPiece(r, c);
            }
            if (piece && piece.color === color && piece.suit) {
                suits.add(piece.suit);
            }
        }
    }
    const reserve = color === 'white'
        ? (state && Array.isArray(state.whiteReserve) ? state.whiteReserve : [])
        : (state && Array.isArray(state.blackReserve) ? state.blackReserve : []);
    for (const piece of reserve) {
        if (piece && piece.suit) suits.add(piece.suit);
    }
    const delayedSpawns = state && Array.isArray(state.delayedSpawns)
        ? state.delayedSpawns
        : [];
    for (const delayed of delayedSpawns) {
        if (delayed && delayed.player === color &&
            delayed.piece && delayed.piece.suit) {
            suits.add(delayed.piece.suit);
        }
    }
    return suits;
}

/**
 * Resolves which bank card `color` would draw next without mutating anything.
 * Returns `{ index, card, topForced, missingSuits }` or null for an empty bank.
 */
function getBankDrawInfo(state, color) {
    const deck = state && Array.isArray(state.deck) ? state.deck : [];
    if (deck.length === 0) return null;

    const present = collectBankPresentSuits(state, color);
    const activeSuits = collectBankActiveSuits(state);
    const missingSuits = activeSuits.filter(suit => !present.has(suit));

    if (state.suitsReset === true || missingSuits.length === 0) {
        const index = deck.length - 1;
        return { index, card: deck[index], topForced: true, missingSuits };
    }

    for (let i = deck.length - 1; i >= 0; i--) {
        const card = deck[i];
        if (card && missingSuits.includes(card.suit)) {
            return { index: i, card, topForced: false, missingSuits };
        }
    }
    const index = deck.length - 1;
    return { index, card: deck[index], topForced: true, missingSuits };
}

/** Index of the card `color` would draw next, or -1 for an empty bank. */
function findBankCardIndexFor(state, color) {
    const info = getBankDrawInfo(state, color);
    return info ? info.index : -1;
}

/** Non-mutating peek at the next bank card for `color` (a copy or null). */
function peekBankCard(state, color) {
    const info = getBankDrawInfo(state, color);
    return info ? { ...info.card } : null;
}

/**
 * Complete mutable game state plus the rules that do not need history.
 * GameEngine extends this with snapshots, notation and repetition tracking,
 * so the AI can clone and simulate the exact same state the engine uses.
 */
class GameState {
    constructor() {
        this.board = new Board();
        this.deck = [];
        this.turn = 'white';
        this.whiteReserve = [];
        this.blackReserve = [];
        this.capturedWhite = [];
        this.capturedBlack = [];
        this.delayedSpawns = [];
        this.spawnEvents = [];
        this.positionHistory = {}; // Key -> count for threefold repetition (AI search copies it)
        this.status = 'playing'; // 'playing' | 'check' | 'checkmate' | 'stalemate' | 'repetition'
        this.winner = null;      // 'white' | 'black' | 'draw' | null
        this.drawReason = null;  // 'stalemate' | 'agreement' | 'suits_agreement' | null
        this.suitsResolved = false;
        this.suitsReset = false;
        this.pendingSuitOffer = false;
        this.gameConfig = null;
        this.rng = null; // null => Math.random(); object with next()/clone() => seeded
    }

    /**
     * Single source of randomness for spawn columns.
     */
    nextRandom() {
        if (!this.rng) return Math.random();
        return typeof this.rng === 'function' ? this.rng() : this.rng.next();
    }

    /**
     * Creates a unique canonical key for the current game position.
     * It lives on GameState because the AI clones state into a GameState and
     * needs the same repetition keys as the real engine.
     */
    getPositionKey() {
        let key = `${this.turn}|`;
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board.grid[r][c];
                if (p) {
                    key += `${r}${c}:${p.color}${p.type}${p.suit || 'X'}${p.squareColor || ''}`;
                    // Pawn's two-square right depends on hasMoved, so it is part of the position
                    if (p.type === 'P') {
                        key += `H${p.hasMoved ? 1 : 0}`;
                    }
                    key += ';';
                }
            }
        }
        key += '|W_RES:';
        for (const p of this.whiteReserve) {
            key += `${p.type}${p.suit}${p.squareColor || ''};`;
        }
        key += '|B_RES:';
        for (const p of this.blackReserve) {
            key += `${p.type}${p.suit}${p.squareColor || ''};`;
        }
        key += '|DELAY:';
        for (const d of this.delayedSpawns) {
            key += `${d.player}:${d.piece.type}${d.piece.suit || 'X'}${d.piece.squareColor || ''};`;
        }
        return key;
    }

    /**
     * Suits available in the current game's deck. Standard games use all four.
     */
    getActiveSuits() {
        return collectBankActiveSuits(this);
    }

    /**
     * Collects the suits the given player still has among their pieces:
     * board pieces (kings have no suit), their reserve and their pending
     * delayed appearances. Suitless pieces do not add a suit.
     */
    getPresentSuits(color) {
        return collectBankPresentSuits(this, color);
    }

    /**
     * Non-mutating peek at the card `color` would draw next (a copy or null).
     */
    peekBankCardFor(color) {
        return peekBankCard(this, color);
    }

    /**
     * Draws a bank card for `color`. Normally the top card is taken, but when
     * the player is missing suits, the topmost card of a missing suit is
     * preferred. Returns the removed card or null when the bank is empty.
     * After a suit reset the rule does not apply (the bank is empty anyway).
     */
    drawBankCardFor(color) {
        const info = getBankDrawInfo(this, color);
        if (!info) return null;
        return this.deck.splice(info.index, 1)[0];
    }

    /**
     * Finds a suitable empty base-rank column for a piece of `playerColor`.
     * Bishops additionally require a square of their own color.
     * Returns null when no suitable square is free.
     * Used for delayed spawns, which ignore check by design.
     */
    findBaseColumn(playerColor, piece, preferCol = null) {
        const baseRow = playerColor === 'white' ? 7 : 0;
        let cols = this.board.getEmptyBaseCols(baseRow);
        if (piece.type === 'B') {
            cols = cols.filter(c => ((baseRow + c) % 2 === 0 ? 'light' : 'dark') === piece.squareColor);
        }
        if (cols.length === 0) return null;
        if (preferCol !== null && cols.includes(preferCol)) return preferCol;
        return cols[Math.floor(this.nextRandom() * cols.length)];
    }

    /**
     * Finds a base-rank square where `piece` can appear without giving check.
     * Possible results:
     * - { status: 'SAFE', column }  a safe square exists (preferCol wins when safe);
     * - { status: 'CHECK' }         suitable squares exist, but all give check;
     * - { status: 'NO_SPACE' }      no suitable empty square exists.
     */
    findBasePlacement(playerColor, piece, preferCol = null) {
        const baseRow = playerColor === 'white' ? 7 : 0;
        let cols = this.board.getEmptyBaseCols(baseRow);
        if (piece.type === 'B') {
            cols = cols.filter(c => ((baseRow + c) % 2 === 0 ? 'light' : 'dark') === piece.squareColor);
        }
        if (cols.length === 0) return { status: 'NO_SPACE' };

        const safeCols = cols.filter(c => !this.wouldGiveNewCheck(piece, baseRow, c, playerColor));
        if (safeCols.length === 0) return { status: 'CHECK' };

        const column = (preferCol !== null && safeCols.includes(preferCol))
            ? preferCol
            : safeCols[Math.floor(this.nextRandom() * safeCols.length)];
        return { status: 'SAFE', column };
    }

    /**
     * Checks whether the appearing `piece` itself attacks the enemy king from (r, c).
     * A check that already existed (e.g. created by the move that triggered the spawn)
     * is irrelevant: only the piece's own attacks count, so two checking pieces
     * cannot appear at the same time.
     */
    wouldGiveNewCheck(piece, r, c, playerColor) {
        const enemyColor = playerColor === 'white' ? 'black' : 'white';
        const enemyKing = this.board.findKing(enemyColor);
        if (!enemyKing) return false;

        const previousPiece = this.board.getPiece(r, c);
        this.board.setPiece(r, c, piece);
        try {
            return GameRules
                .getPseudoLegalMoves(this.board, r, c)
                .some(m => m.r === enemyKing.r && m.c === enemyKing.c);
        } finally {
            // Always restore the board, even if the attack check throws.
            if (previousPiece) {
                this.board.setPiece(r, c, previousPiece);
            } else {
                this.board.removePiece(r, c);
            }
        }
    }

    /**
     * Puts a delayed spawn onto the base rank, or queues it to the reserve when no square is free.
     */
    tryPlaceDelayedSpawn(delayed, playerColor, preferCol = null) {
        const col = this.findBaseColumn(playerColor, delayed.piece, preferCol);
        if (col === null) {
            (playerColor === 'white' ? this.whiteReserve : this.blackReserve).push(delayed.piece);
            this.spawnEvents.push({
                piece: delayed.piece,
                player: playerColor,
                type: 'reserve_queued'
            });
            return;
        }

        const baseRow = playerColor === 'white' ? 7 : 0;
        this.board.setPiece(baseRow, col, delayed.piece);
        this.spawnEvents.push({
            piece: delayed.piece,
            r: baseRow,
            c: col,
            type: 'delayed_spawn_placed'
        });
    }

    /**
     * Deploys the whole reserve of `playerColor` onto its base rank.
     * Pieces are scanned in reserve order: a piece without a suitable square is
     * skipped so the following pieces can still appear. A piece is delayed only
     * when every suitable square would give check.
     */
    deployReserves(playerColor, preferCol = null) {
        const reserve = playerColor === 'white' ? this.whiteReserve : this.blackReserve;
        const baseRow = playerColor === 'white' ? 7 : 0;

        while (reserve.length > 0) {
            let acted = false;

            for (let i = 0; i < reserve.length; i++) {
                const piece = reserve[i];
                const placement = this.findBasePlacement(
                    playerColor,
                    piece,
                    i === 0 ? preferCol : null
                );

                // No suitable square for this piece: keep it and try the next one.
                if (placement.status === 'NO_SPACE') continue;

                reserve.splice(i, 1);
                acted = true;

                if (placement.status === 'CHECK') {
                    // Rule: a piece that would give check on appearance is delayed by one own move
                    this.delayedSpawns.push({ piece, player: playerColor });
                    this.spawnEvents.push({
                        piece,
                        player: playerColor,
                        type: 'delayed_check_queued'
                    });
                } else {
                    this.board.setPiece(baseRow, placement.column, piece);
                    this.spawnEvents.push({
                        piece,
                        r: baseRow,
                        c: placement.column,
                        type: 'reserve_spawn'
                    });
                }

                // Restart the scan so the remaining pieces keep their order.
                break;
            }

            // Nothing can be placed or delayed: the base rank cannot accept the rest.
            if (!acted) break;
        }
    }

    /**
     * Places a freshly drawn bank piece using the same placement rules as reserves:
     * a safe square immediately, a checking-only board into delayedSpawns, and
     * no suitable square into the reserve.
     */
    placeBankPiece(piece, playerColor) {
        const baseRow = playerColor === 'white' ? 7 : 0;
        const placement = this.findBasePlacement(playerColor, piece);

        if (placement.status === 'NO_SPACE') {
            (playerColor === 'white' ? this.whiteReserve : this.blackReserve).push(piece);
            this.spawnEvents.push({
                piece,
                player: playerColor,
                type: 'reserve_queued'
            });
            return;
        }

        if (placement.status === 'CHECK') {
            // Rule: a piece that would give check on appearance is delayed by one own move
            this.delayedSpawns.push({ piece, player: playerColor });
            this.spawnEvents.push({
                piece,
                player: playerColor,
                type: 'delayed_check_queued'
            });
            return;
        }

        this.board.setPiece(baseRow, placement.column, piece);
        this.spawnEvents.push({
            piece,
            player: playerColor,
            r: baseRow,
            c: placement.column,
            type: 'bank_spawn'
        });
    }

    /**
     * Applies one legal move and every consequence of it: promotion, capture,
     * bank draw, delayed spawns, reserve deployment, status and turn switch.
     * It intentionally does not touch history, notation, repetition or the
     * suit-draw offer; GameEngine.makeMove() adds those on top.
     */
    applyMoveCore(fromR, fromC, toR, toC, promotionChoice = null, options = {}) {
        this.spawnEvents = [];
        const movingColor = this.turn;
        const opponentColor = movingColor === 'white' ? 'black' : 'white';
        const capturedPiece = this.board.getPiece(toR, toC);
        const piece = this.board.getPiece(fromR, fromC);

        // 1. Move piece
        this.board.removePiece(fromR, fromC);
        this.board.setPiece(toR, toC, piece);
        piece.hasMoved = true;

        const movingPieceType = piece.type;
        const movingPieceSuit = piece.suit;

        // 2. Handle Pawn Promotion (any stronger piece + any suit chosen by player)
        // After a suit reset there are no suits left, so only the piece type is chosen.
        let isPromotion = false;
        if (piece.type === 'P') {
            const promoRank = movingColor === 'white' ? 0 : 7;
            if (toR === promoRank) {
                isPromotion = true;
                const suitsAreReset = this.suitsReset;
                const hasValidChoice = promotionChoice && promotionChoice.type &&
                    (suitsAreReset || promotionChoice.suit);
                if (hasValidChoice) {
                    piece.type = promotionChoice.type;
                    piece.suit = suitsAreReset ? null : promotionChoice.suit;
                    if (piece.type === 'B') {
                        piece.squareColor = (toR + toC) % 2 === 0 ? 'light' : 'dark';
                    } else {
                        piece.squareColor = null;
                    }
                } else {
                    piece.type = 'Q'; // Fallback to Queen
                    if (suitsAreReset) piece.suit = null;
                    piece.squareColor = null;
                }
            }
        }

        // 3. Handle Capture and Bank Draw (placement is deferred: reserves get priority)
        let bankPiece = null;
        if (capturedPiece) {
            if (capturedPiece.color === 'white') {
                this.capturedWhite.push(capturedPiece);
            } else {
                this.capturedBlack.push(capturedPiece);
            }

            // Opponent draws a replacement card from the bank
            if (this.deck.length > 0) {
                const card = this.drawBankCardFor(opponentColor);
                bankPiece = createPiece(card.type, opponentColor, card.suit, card.squareColor || null);
            }
        }

        // 4. Handle Moving Player's Delayed Spawns (Rule: appears after the player's move)
        const movingBaseRow = movingColor === 'white' ? 7 : 0;
        const preferCol = fromR === movingBaseRow ? fromC : null;
        const remainingDelayed = [];
        for (const delayed of this.delayedSpawns) {
            if (delayed.player === movingColor) {
                this.tryPlaceDelayedSpawn(delayed, movingColor, preferCol);
            } else {
                remainingDelayed.push(delayed);
            }
        }
        this.delayedSpawns = remainingDelayed;

        // 5. Deploy reserves for BOTH sides after every move (repeatedly, while
        //    a matching empty base-rank square remains). Reserves always get
        //    priority over a freshly drawn bank piece.
        this.deployReserves(movingColor, preferCol);
        this.deployReserves(opponentColor);

        // 5b. Only now place the bank replacement drawn in step 3, so that
        //     reservists are never bypassed by a new card.
        if (bankPiece) {
            this.placeBankPiece(bankPiece, opponentColor);
        }

        // 6. Check Game Status for Opponent
        const isOpponentInCheck = GameRules.isKingInCheck(this.board, opponentColor);
        const opponentMoves = GameRules.getAllLegalMoves(this.board, opponentColor);

        // A move clears any previous draw reason; only a stalemate below can set it again
        this.drawReason = null;

        if (opponentMoves.length === 0) {
            if (isOpponentInCheck) {
                this.status = 'checkmate';
                this.winner = movingColor;
            } else {
                this.status = 'stalemate';
                this.winner = 'draw';
                this.drawReason = 'stalemate';
            }
        } else if (isOpponentInCheck) {
            this.status = 'check';
        } else {
            this.status = 'playing';
        }

        // 7. Switch turn
        this.turn = opponentColor;

        // 7b. Optional threefold tracking for AI search. makeMove() keeps its
        // own repetition logic, so it calls applyMoveCore() without this flag.
        if (options.trackRepetition) {
            if (!this.positionHistory) this.positionHistory = {};
            const positionKey = this.getPositionKey();
            const count = (this.positionHistory[positionKey] || 0) + 1;
            this.positionHistory[positionKey] = count;
            if (count >= 3 &&
                this.status !== 'checkmate' &&
                this.status !== 'stalemate') {
                this.status = 'repetition';
                this.winner = 'draw';
                this.drawReason = 'repetition';
            }
        }

        return {
            movingColor,
            opponentColor,
            movingPiece: piece,
            capturedPiece,
            isPromotion,
            movingPieceType,
            movingPieceSuit,
            opponentInCheck: isOpponentInCheck,
            opponentMoves,
            spawnEvents: [...this.spawnEvents]
        };
    }

    /**
     * Independent copy of the complete state, used by the AI search.
     */
    cloneState() {
        const s = new GameState();
        s.board = this.board.clone();
        s.deck = [...this.deck]; // bank cards are only read and popped, never mutated
        s.whiteReserve = this.whiteReserve.map(p => ({ ...p }));
        s.blackReserve = this.blackReserve.map(p => ({ ...p }));
        s.capturedWhite = this.capturedWhite.map(p => ({ ...p }));
        s.capturedBlack = this.capturedBlack.map(p => ({ ...p }));
        s.delayedSpawns = this.delayedSpawns.map(d => ({
            piece: { ...d.piece },
            player: d.player
        }));
        s.spawnEvents = [];
        s.positionHistory = { ...(this.positionHistory || {}) };
        s.turn = this.turn;
        s.status = this.status;
        s.winner = this.winner;
        s.drawReason = this.drawReason;
        s.suitsResolved = this.suitsResolved;
        s.suitsReset = this.suitsReset;
        s.pendingSuitOffer = this.pendingSuitOffer;
        s.gameConfig = this.gameConfig;
        s.rng = this.rng && typeof this.rng.clone === 'function'
            ? this.rng.clone()
            : this.rng;
        return s;
    }
}

/**
 * Game Engine managing game loop, bank, reserves, turn cycle, and notation
 */
class GameEngine extends GameState {
    constructor() {
        super();
        this.moveHistory = [];
        this.lastMove = null;
        this.snapshots = [];     // State snapshots for undo
        this.positionHistory = {}; // Key -> count for threefold repetition
        this.startingPoints = 0; // Total starting points per player
        // Unresolved threefold repetition: makeMove() blocks further moves
        // until the controller calls resolveRepetition(). Once declined the
        // offer is not raised again for the rest of the game.
        this.pendingRepetition = false;
        this.repetitionDeclined = false;
    }

    /**
     * Starts a new game. A custom configuration may be supplied; the standard
     * 44-card setup is used when it is omitted.
     *
     * All potentially failing work happens on local state first, so an
     * impossible custom configuration leaves the current game untouched.
     */
    startNewGame(targetSum = null, config = null) {
        const gameConfig = validateGameConfig(config);
        const deck = createDeck(gameConfig);
        const newBoard = new Board();

        const finalSum = newBoard.setupInitialPosition(
            deck,
            targetSum,
            gameConfig,
            board => !GameRules.hasAnyCapture(board)
        );

        // Keep exactly the requested number of bank cards. The remaining deck
        // is already shuffled, so truncation is a random subset.
        if (deck.length < gameConfig.bankSize) {
            throw new Error('В колоде недостаточно карт для выбранного размера банка.');
        }
        if (deck.length > gameConfig.bankSize) {
            for (let i = deck.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [deck[i], deck[j]] = [deck[j], deck[i]];
            }
            deck.length = gameConfig.bankSize;
        }

        this.board = newBoard;
        this.deck = deck;
        this.gameConfig = gameConfig;
        this.startingPoints = finalSum;
        this.turn = 'white';
        this.whiteReserve = [];
        this.blackReserve = [];
        this.capturedWhite = [];
        this.capturedBlack = [];
        this.moveHistory = [];
        this.status = 'playing';
        this.winner = null;
        this.drawReason = null;
        this.lastMove = null;
        this.spawnEvents = [];
        this.snapshots = [];
        this.delayedSpawns = [];
        this.positionHistory = {};
        this.suitsResolved = false;
        this.suitsReset = false;
        this.pendingSuitOffer = false;
        this.pendingRepetition = false;
        this.repetitionDeclined = false;
        this.rng = new SeededRng((Math.random() * 0x100000000) >>> 0);

        const initialKey = this.getPositionKey();
        this.positionHistory[initialKey] = 1;
    }

    /**
     * True when the current status means the game is over (no further moves allowed)
     */
    isGameOver() {
        return this.status === 'checkmate' ||
               this.status === 'stalemate' ||
               this.status === 'repetition';
    }

    /**
     * Records the current position in the threefold repetition history and
     * returns its key. Used after a suit reset, because the resulting position
     * is new and its first appearance must be counted.
     */
    recordCurrentPosition() {
        const key = this.getPositionKey();
        this.positionHistory[key] = (this.positionHistory[key] || 0) + 1;
        return key;
    }

    /**
     * Undo last executed move and restore previous board state
     */
    undoMove() {
        if (!this.snapshots || this.snapshots.length === 0) {
            return false;
        }
        const prev = this.snapshots.pop();
        this.board = prev.board;
        this.turn = prev.turn;
        this.deck = prev.deck ? [...prev.deck] : [];
        this.whiteReserve = prev.whiteReserve ? prev.whiteReserve.map(p => ({ ...p })) : [];
        this.blackReserve = prev.blackReserve ? prev.blackReserve.map(p => ({ ...p })) : [];
        this.capturedWhite = prev.capturedWhite ? prev.capturedWhite.map(p => ({ ...p })) : [];
        this.capturedBlack = prev.capturedBlack ? prev.capturedBlack.map(p => ({ ...p })) : [];
        this.moveHistory = prev.moveHistory;
        this.status = prev.status;
        this.winner = prev.winner;
        this.drawReason = prev.drawReason ?? null;
        this.lastMove = prev.lastMove;
        this.spawnEvents = [];
        this.delayedSpawns = prev.delayedSpawns ? prev.delayedSpawns.map(d => ({ piece: { ...d.piece }, player: d.player })) : [];
        this.positionHistory = prev.positionHistory ? { ...prev.positionHistory } : {};
        this.suitsResolved = !!prev.suitsResolved;
        this.suitsReset = !!prev.suitsReset;
        this.pendingSuitOffer = !!prev.pendingSuitOffer;
        this.pendingRepetition = !!prev.pendingRepetition;
        this.repetitionDeclined = !!prev.repetitionDeclined;
        this.rng = prev.rng && typeof prev.rng.clone === 'function'
            ? prev.rng.clone()
            : prev.rng;
        return true;
    }

    /**
     * Execute a move from (fromR, fromC) to (toR, toC)
     * Optional promotionChoice: { type: 'Q'|'R'|'B'|'N', suit: 'spades'|'clubs'|'hearts'|'diamonds' }
     * After engine.suitsReset the suit is omitted (or null) and the piece stays suitless.
     * Returns result object with move details
     */
    makeMove(fromR, fromC, toR, toC, promotionChoice = null) {
        if (this.pendingSuitOffer) {
            return { success: false, reason: 'Pending suit offer' };
        }
        if (this.pendingRepetition) {
            return { success: false, reason: 'Pending repetition decision' };
        }
        if (this.isGameOver()) {
            return { success: false, reason: 'Game over' };
        }

        const piece = this.board.getPiece(fromR, fromC);
        if (!piece || piece.color !== this.turn) {
            return { success: false, reason: 'Not your turn or no piece' };
        }

        const legalMoves = GameRules.getLegalMoves(this.board, fromR, fromC);
        const isValid = legalMoves.some(m => m.r === toR && m.c === toC);
        if (!isValid) {
            return { success: false, reason: 'Illegal move' };
        }

        // Remember whether any spawn queue (reserves / delayed appearance)
        // existed before the move: emptying queues is an offer trigger.
        const hadSpawnQueue = this.whiteReserve.length > 0 ||
            this.blackReserve.length > 0 ||
            this.delayedSpawns.length > 0;

        // Save state snapshot before mutating. Pieces are shallow-copied because
        // every piece field is a primitive, but lists and the board must be
        // independent so that undo restores suits exactly.
        this.snapshots.push({
            board: this.board.clone(),
            turn: this.turn,
            deck: [...this.deck],
            whiteReserve: this.whiteReserve.map(p => ({ ...p })),
            blackReserve: this.blackReserve.map(p => ({ ...p })),
            capturedWhite: this.capturedWhite.map(p => ({ ...p })),
            capturedBlack: this.capturedBlack.map(p => ({ ...p })),
            moveHistory: [...this.moveHistory],
            status: this.status,
            winner: this.winner,
            drawReason: this.drawReason,
            lastMove: this.lastMove ? { ...this.lastMove } : null,
            delayedSpawns: this.delayedSpawns.map(d => ({ piece: { ...d.piece }, player: d.player })),
            positionHistory: { ...this.positionHistory },
            suitsResolved: this.suitsResolved,
            suitsReset: this.suitsReset,
            pendingSuitOffer: this.pendingSuitOffer,
            pendingRepetition: this.pendingRepetition,
            repetitionDeclined: this.repetitionDeclined,
            rng: this.rng && typeof this.rng.clone === 'function' ? this.rng.clone() : this.rng
        });

        // Apply the complete move once. History, notation, the suit-draw offer
        // and threefold repetition are added by this wrapper on top of it.
        const core = this.applyMoveCore(fromR, fromC, toR, toC, promotionChoice);
        const capturedPiece = core.capturedPiece;
        const isPromotion = core.isPromotion;

        const moveNotation = this.formatNotation(
            core.movingPieceType, core.movingPieceSuit, core.movingPiece,
            fromR, fromC, toR, toC, capturedPiece, isPromotion,
            core.opponentInCheck,
            core.opponentMoves.length === 0 && core.opponentInCheck
        );

        this.lastMove = {
            from: { r: fromR, c: fromC },
            to: { r: toR, c: toC },
            piece: core.movingPiece,
            captured: capturedPiece,
            notation: moveNotation,
            // The actual promotion result (type + suit), needed by the review
            // screen to match the played move with an analysed root move.
            promotionChoice: isPromotion
                ? { type: core.movingPiece.type, suit: core.movingPiece.suit || null }
                : null,
            spawnEvents: [...core.spawnEvents]
        };

        this.moveHistory.push(this.lastMove);

        // 8. Empty-bank suit offer: evaluated once per move, after captures, reserve
        //    deployment and delayed spawns are fully processed, and after the
        //    mate/stalemate status is known. While the offer is pending, threefold
        //    repetition is intentionally not processed for this move.
        const suitDrawOffer = this.shouldOfferSuitDraw({
            hadCapture: !!capturedPiece,
            hadPromotion: isPromotion,
            hadSpawnQueue
        });

        if (suitDrawOffer) {
            this.pendingSuitOffer = true;
            return {
                success: true,
                lastMove: this.lastMove,
                status: this.status,
                winner: this.winner,
                threefold: false,
                suitDrawOffer: true,
                positionKey: this.getPositionKey()
            };
        }

        // 9. Check Threefold Repetition
        const currentPosKey = this.getPositionKey();
        this.positionHistory[currentPosKey] = (this.positionHistory[currentPosKey] || 0) + 1;
        const isThreefold = this.positionHistory[currentPosKey] >= 3;
        this.pendingRepetition = isThreefold && !this.repetitionDeclined;

        return {
            success: true,
            lastMove: this.lastMove,
            status: this.status,
            winner: this.winner,
            threefold: isThreefold,
            suitDrawOffer: false,
            positionKey: currentPosKey
        };
    }

    /**
     * Resolves a pending threefold repetition. Accepting ends the game as a
     * draw; declining keeps it going and silences the offer until the end of
     * the game. The engine never decides this on its own: makeMove() only
     * records `pendingRepetition` and blocks further moves until this runs.
     */
    resolveRepetition(accepted) {
        if (!this.pendingRepetition) {
            return { success: false, reason: 'No pending repetition' };
        }
        this.pendingRepetition = false;
        if (accepted) {
            this.status = 'repetition';
            this.winner = 'draw';
            this.drawReason = 'repetition';
        } else {
            this.repetitionDeclined = true;
        }
        return {
            success: true,
            accepted: !!accepted,
            status: this.status,
            winner: this.winner
        };
    }

    /**
     * Collects the sets of suits still present on each side's board pieces.
     * Kings and suitless pieces are ignored: only real suited pieces count.
     */
    getBoardSuitSets() {
        const white = new Set();
        const black = new Set();
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const p = this.board.getPiece(r, c);
                if (!p || !p.suit || p.type === 'K') continue;
                (p.color === 'white' ? white : black).add(p.suit);
            }
        }
        return { white, black };
    }

    /**
     * True when the "empty bank + different suits" draw should be offered.
     * All conditions must hold:
     * - the bank (deck) is empty, both reserves and the delayed queue are empty;
     * - both sides still have at least one suited board piece and their suit sets
     *   do not intersect;
     * - the offer was not resolved earlier this game;
     * - the move did not finish the game by mate or stalemate;
     * - this move captured, promoted, or emptied the spawn queues.
     */
    shouldOfferSuitDraw({ hadCapture = false, hadPromotion = false, hadSpawnQueue = false } = {}) {
        if (this.suitsResolved || this.pendingSuitOffer) return false;
        if (!hadCapture && !hadPromotion && !hadSpawnQueue) return false;
        if (this.deck.length !== 0) return false;
        if (this.whiteReserve.length > 0 || this.blackReserve.length > 0 || this.delayedSpawns.length > 0) {
            return false;
        }
        if (this.status === 'checkmate' || this.status === 'stalemate') return false;

        const { white, black } = this.getBoardSuitSets();
        if (white.size === 0 || black.size === 0) return false;
        for (const suit of white) {
            if (black.has(suit)) return false;
        }
        return true;
    }

    /**
     * Removes suits from every piece that is still in play (board, reserves and the
     * delayed queue). Captured pieces keep the suit they were captured with, and
     * bishop square colours are never touched.
     */
    resetSuits() {
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const piece = this.board.getPiece(r, c);
                if (piece) piece.suit = null;
            }
        }
        for (const piece of this.whiteReserve) piece.suit = null;
        for (const piece of this.blackReserve) piece.suit = null;
        for (const delayed of this.delayedSpawns) delayed.piece.suit = null;
        this.suitsReset = true;
    }


    formatNotation(originalType, originalSuit, currentPiece, fromR, fromC, toR, toC, captured, isPromotion, isCheck, isCheckmate) {
        const fromNot = Board.toNotation(fromR, fromC);
        const toNot = Board.toNotation(toR, toC);
        const pieceSymbol = originalType === 'P' ? '' : (originalType === 'N' ? 'N' : originalType);
        const suitSymbol = originalSuit ? SUITS[originalSuit].symbol : '';
        const capSymbol = captured ? 'x' : '-';
        let notStr = `${pieceSymbol}${suitSymbol ? suitSymbol : ''}${fromNot}${capSymbol}${toNot}`;
        if (isPromotion) {
            const promoPieceSym = currentPiece.type === 'N' ? 'N' : currentPiece.type;
            const promoSuitSym = currentPiece.suit ? SUITS[currentPiece.suit].symbol : '';
            notStr += `=${promoPieceSym}${promoSuitSym}`;
        }
        if (isCheckmate) notStr += '#';
        else if (isCheck) notStr += '+';
        return notStr;
    }
}

/**
 * Chess Durak - Intelligent AI Engine
 *
 * Medium and hard search the full game state (board, bank composition, reserves,
 * delayed spawns, captures, suit-reset flag and status) by cloning a
 * GameState and applying real moves through applyMoveCore().
 *
 * Design notes:
 * - the search is iterative-deepening alpha-beta with quiescence;
 * - move generation uses make/undo instead of cloning the board;
 * - the bank order is hidden by default ("fair bank"): a copy of the deck is
 *   shuffled before the search, so the AI knows the composition but not the
 *   order of the remaining cards;
 * - medium keeps its random noise, but the RNG can be injected through an
 *   optional parameter for reproducible benchmarks.
 */
const MATE = 100000;
const MATE_THRESHOLD = MATE - 1000;
/**
 * Shared hard gameplay search budget. The review profile aliases this object,
 * so a game move and its post-game analysis run the same iterative-deepening
 * search (depth, soft/hard deadlines and root promotion/check extensions).
 */
const HARD_SEARCH_PROFILE = Object.freeze({
    maxDepth: 4,
    softMs: 1500,
    hardMs: 2000
});
const RESERVE_WEIGHT = 0.9;
const DELAYED_WEIGHT = 0.9;

/**
 * Deterministic fair-bank seed derived only from the visible position: board,
 * reserves, delayed spawns, the multiset of bank cards and side to move (plus
 * whether the bank preview is visible). The hidden deck *order* is deliberately
 * excluded, so the same visible position gets the same search scenario in
 * gameplay and in the post-game review (where the deck is restored from the
 * snapshot). This replaces an unseeded random shuffle that could pick a
 * different scenario for every search.
 */
function positionSearchSeed(state, color, bankVisible = false) {
    const parts = [];
    const pieceKey = piece => piece
        ? `${piece.type || ''}:${piece.color || ''}:${piece.suit || ''}:${piece.squareColor || ''}`
        : '.';
    if (state && state.board && typeof state.board.getPiece === 'function') {
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                parts.push(pieceKey(state.board.getPiece(r, c)));
            }
        }
    }
    const reserveKey = list => (Array.isArray(list) ? list : [])
        .map(pieceKey).join(',');
    parts.push(`wR:${reserveKey(state && state.whiteReserve)}`);
    parts.push(`bR:${reserveKey(state && state.blackReserve)}`);
    const delayed = state && Array.isArray(state.delayedSpawns)
        ? state.delayedSpawns : [];
    parts.push('d:' + delayed
        .map(entry => `${entry && entry.player ? entry.player : ''}=${pieceKey(entry && entry.piece)}`)
        .join(','));
    // Bank cards are hashed as a sorted multiset: only the known composition
    // is visible, never the hidden deck order.
    const deck = state && Array.isArray(state.deck)
        ? state.deck.map(pieceKey).sort()
        : [];
    parts.push('deck:' + deck.join(','));
    const config = state && state.gameConfig;
    if (config) {
        const suits = Array.isArray(config.suits) ? [...config.suits].sort().join(',') : '';
        const pieces = Array.isArray(config.pieces) ? [...config.pieces].sort().join(',') : '';
        parts.push(`config:${suits}|${pieces}|${config.bankSize || 0}`);
    }
    parts.push(`turn:${(color || (state && state.turn) || '')}`);
    parts.push(`suits:${state && state.suitsResolved ? 1 : 0}${state && state.suitsReset ? 1 : 0}`);
    parts.push(`bankVisible:${bankVisible ? 1 : 0}`);
    const text = parts.join('|');
    let hash = 2166136261 >>> 0;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 16777619) >>> 0;
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x85EBCA6B) >>> 0;
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0xC2B2AE35) >>> 0;
    hash ^= hash >>> 16;
    return hash >>> 0;
}

// Precomputed positional terms for evaluateBoard(): the centre bonus per
// square and the pawn advance bonus per rank. Both were recomputed with
// Math.abs() for every piece on every leaf, which is pure overhead.
const CENTER_BONUS = new Array(64);
for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        CENTER_BONUS[r * 8 + c] = (7 - centerDist) * 5;
    }
}
const WHITE_PAWN_ADVANCE = new Array(8);
const BLACK_PAWN_ADVANCE = new Array(8);
for (let r = 0; r < 8; r++) {
    WHITE_PAWN_ADVANCE[r] = (7 - r) * 18;
    BLACK_PAWN_ADVANCE[r] = r * 18;
}

const TT_MAX_ENTRIES = 200000;
const MAX_QDEPTH_HARD = 6;
const MAX_QDEPTH_MEDIUM = 4;
// Forced check replies may continue past the normal quiescence horizon, but
// only up to a separate (small) limit. At the absolute limit the score keeps
// an explicit penalty for being in check instead of the calm stand-pat value.
const MAX_QCHECK_HARD = 4;
const MAX_QCHECK_MEDIUM = 2;
const Q_CHECK_PENALTY = 50;
const Q_DELTA = 200;
const MAX_EXTENSIONS = 2;

const TYPE_CODES = { P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6 };
const COLOR_CODES = { white: 1, black: 2 };
const SUIT_CODES = { spades: 1, clubs: 2, hearts: 3, diamonds: 4 };
const SQUARE_CODES = { light: 1, dark: 2 };

const STATUS_CODES = {
    playing: 1,
    check: 2,
    checkmate: 3,
    stalemate: 4,
    repetition: 5
};

function sameMove(a, b) {
    return !!a && !!b &&
        a.from.r === b.from.r && a.from.c === b.from.c &&
        a.to.r === b.to.r && a.to.c === b.to.c;
}
class ChessDurakAI {
    constructor(engine) {
        this.engine = engine;
        this.searchDeadline = 0;
        this.softDeadline = 0;
        this._nodes = 0;
        this._searchNodes = 0;
        this._maxPly = 0;
        this.searchAborted = false;
        this._shouldStop = null;
        this.isHard = false;
        this.useTT = true;
        this.rand = Math.random;

        // Search tables are re-created for every findBestMove().
        this.killers = [];
        this.history = new Int32Array(64 * 64 * 2);
        this.tt = new Map();
        this.lastStats = null;

        // Scratch buffers for evaluateBoard(): pseudo-legal moves are written
        // here instead of allocating a move list for every piece on every leaf.
        this._moveR = new Int32Array(64);
        this._moveC = new Int32Array(64);
        this._moveCap = new Uint8Array(64);
    }

    /**
     * Choose the best move for the AI color.
     *
     * Optional `options`:
     * - `rand`: RNG function used for medium noise (default Math.random);
     * - `seed`: seed for the fair-bank shuffle; omitted/null derives it
     *   deterministically from the visible position (`positionSearchSeed`), so
     *   gameplay and review see the same scenario;
     * - `fairBank`: set to false to restore the old "see the deck" behaviour;
     * - `bankVisible`: true when the next bank cards are shown to both
     *   players; pins only those cards at the root and fair-shuffles the rest.
     *   Default false keeps the plain fairBank shuffle; ignored when
     *   `fairBank` is false;
     * - `state`: analyze this GameState instead of `this.engine` (the object
     *   must provide `cloneState()`, i.e. be a GameState);
     * - `maxDepth`, `softMs`, `hardMs`: per-call search budget overrides;
     * - `rootMove` + `rootPromotion`: restrict the search to one legal root
     *   move (same root promotion/check extension and seed as a full root
     *   search). Used by review to score the played move at exactly the same
     *   depth/profile instead of ranking every root move;
     * - `collectScores`: also return the exact score of every root move of the
     *   last completed iteration (disables root alpha pruning);
     * - `focusPromotion`: review hint `{ type, suit, from?, to? }`; the played
     *   promotion is scored first across all promotion moves when
     *   `collectScores` expands promotion alternatives;
     * - `shouldStop`: external cancellation callback, checked between root
     *   moves and inside `timeUp()`.
     */
    async findBestMove(color, difficulty = 'medium', options = {}) {
        const rand = typeof options.rand === 'function' ? options.rand : Math.random;
        // The analysis screen searches historical snapshots: `state` replaces
        // the live engine as the root position and as the promotion-notation
        // source, everything else is unchanged.
        const source = options.state && typeof options.state.cloneState === 'function'
            ? options.state
            : this.engine;
        const root = source.cloneState();
        if (root.turn !== color) {
            throw new Error(
                `findBestMove: color ${color} does not match position turn ${root.turn}`
            );
        }
        const legalMoves = GameRules.getAllLegalMoves(root.board, color);
        if (legalMoves.length === 0) return null;

        // Optional single-root-move mode: the played move is scored by the
        // same search profile/seed/root extension as the best-move search.
        let forcedMove = null;
        if (options.rootMove && options.rootMove.from && options.rootMove.to) {
            const wanted = options.rootMove;
            forcedMove = legalMoves.find(move =>
                move.from.r === wanted.from.r && move.from.c === wanted.from.c &&
                move.to.r === wanted.to.r && move.to.c === wanted.to.c
            ) || null;
            if (!forcedMove) return null;
        }

        const opponentColor = color === 'white' ? 'black' : 'white';

        if (difficulty === 'easy') {
            // Easy: prioritize captures, otherwise random. No search.
            // The call order is kept identical to the original bot so an
            // injected RNG reproduces its baseline behaviour.
            const captures = legalMoves.filter(m => m.isCapture);
            const pick = list => {
                const value = rand();
                const unit = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
                return list[Math.min(list.length - 1, Math.floor(unit * list.length))];
            };
            let chosenMove = null;
            if (captures.length > 0 && rand() < 0.7) {
                chosenMove = pick(captures);
            } else {
                chosenMove = pick(legalMoves);
            }
            if (chosenMove) {
                chosenMove.promotionChoice = this.getPromotionChoice(source, chosenMove, color);
            }
            return chosenMove;
        }

        // Fair bank: the composition is known, the order is not. Shuffling a
        // copy before the search removes the "peek at the top card" effect.
        // When the bank preview is visible, only the two shown cards are pinned
        // at the top; the rest of the deck stays an unknown fair shuffle.
        // Derive the omitted seed from the visible position so the same
        // position searches the same bank scenario in gameplay and review.
        // The derived shuffle starts from a canonical deck order so the hidden
        // order never leaks into the search scenario. Tests/benchmarks that
        // pass an explicit `seed` keep the historical raw-deck shuffle.
        const derivedSeed = options.seed === undefined || options.seed === null;
        const bankSeed = derivedSeed
            ? positionSearchSeed(root, color, options.bankVisible === true)
            : options.seed;
        if (options.fairBank !== false) {
            root.deck = options.bankVisible === true
                ? this.buildVisibleBankDeck(root, bankSeed)
                : this.shuffleDeck(
                    derivedSeed ? this.canonicalBankRemainder(root.deck) : root.deck,
                    bankSeed
                );
        }

        const isHard = (difficulty === 'hard');
        const requestedDepth = Number.isFinite(options.maxDepth)
            ? Math.max(1, Math.trunc(options.maxDepth))
            : (isHard ? HARD_SEARCH_PROFILE.maxDepth : 3);
        const maxDepth = requestedDepth;
        const softMs = Number.isFinite(options.softMs)
            ? Math.max(1, options.softMs)
            : (isHard ? HARD_SEARCH_PROFILE.softMs : 800);
        const hardMs = Number.isFinite(options.hardMs)
            ? Math.max(softMs, options.hardMs)
            : Math.max(softMs, isHard ? HARD_SEARCH_PROFILE.hardMs : 800);
        const collectScores = options.collectScores === true;
        this._shouldStop = typeof options.shouldStop === 'function'
            ? options.shouldStop
            : null;
        const start = Date.now();

        // Review expands promotions *after* the base iteration. Reserve a
        // slice of the hard budget for that expansion while promotions exist:
        // otherwise a dense root can consume the whole deadline and the
        // played variant would never be scored (M13/D1–D2).
        const hasPromotion = collectScores &&
            legalMoves.some(move => this.isPromotionMove(root, move, color));
        const promotionReserveMs = hasPromotion
            ? Math.min(800, Math.max(0, Math.floor((hardMs - softMs) * 0.5)))
            : 0;

        this.softDeadline = start + softMs;
        this.searchDeadline = start + hardMs - promotionReserveMs;
        this._nodes = 0;
        this._searchNodes = 0;
        this._maxPly = 0;
        this.searchAborted = false;
        this.isHard = isHard;
        this.useTT = options.useTT !== false;
        // Without a deterministic RNG the spawn columns are not reproducible,
        // so reusing TT entries across branches would be unsound.
        if (!root.rng || typeof root.rng.state !== 'number') this.useTT = false;
        this.rand = rand;
        this.killers = [];
        this.history.fill(0);
        this.tt = new Map();

        // Ordering is computed once per root call; it uses `rand` only for
        // medium noise and never consumes the state RNG.
        const searchMoves = forcedMove ? [forcedMove] : legalMoves;
        const orderedMoves = this.orderMoves(root, searchMoves, color, isHard, 0, null);

        // Root candidates are legal moves. The iterative deepening runs over
        // one candidate per legal move, so promotion variants do not reduce
        // the reached depth. In review mode (`collectScores`) the alternatives
        // are evaluated after the last completed depth in
        // `expandPromotionScores()` — same depth, independent TT (M13/R1+R2+R3).
        const rootCandidates = [];
        if (forcedMove) {
            rootCandidates.push({
                move: forcedMove,
                promotionChoice: options.rootPromotion !== undefined
                    ? options.rootPromotion
                    : undefined
            });
        } else {
            for (const move of orderedMoves) {
                const promotion = collectScores
                    ? this.getPromotionChoice(root, move, color)
                    : null;
                rootCandidates.push({
                    move,
                    // The base promotion choice is the AI's Q/suit; alternatives
                    // are added as extra root scores below. `undefined` means
                    // "decide inside the loop" for the game path.
                    promotionChoice: collectScores ? promotion : undefined
                });
            }
        }

        let bestCandidate = null;
        let bestScore = -Infinity;
        let depthCompleted = 0;
        let previousIterationMs = 0;
        let completedScores = null;

        // Iterative deepening: only a fully completed depth may replace the
        // best move. A depth that ran out of time inside minimax is discarded,
        // so the result of the last fully completed depth remains selected.
        for (let depth = 1; depth <= maxDepth; depth++) {
            if (depth > 1) {
                if (Date.now() >= this.softDeadline) break;

                // Do not start an iteration that is very unlikely to finish
                // inside the soft budget (previous iteration x 3).
                if (previousIterationMs > 0 &&
                    Date.now() + previousIterationMs * 3 > this.softDeadline) {
                    break;
                }
            }

            const iterationStart = Date.now();
            this.searchAborted = false;
            let iterationBest = null;
            let iterationScore = -Infinity;
            let completed = true;
            const scoreByMove = new Map();

            for (const candidate of rootCandidates) {
                // An already started iteration runs until the hard deadline;
                // the soft deadline only decides whether a new depth starts.
                if (Date.now() >= this.searchDeadline) {
                    completed = false;
                    break;
                }

                if (this._shouldStop && this._shouldStop()) {
                    this.searchAborted = true;
                    completed = false;
                    break;
                }

                await this.yieldToEventLoop();

                if (Date.now() >= this.searchDeadline) {
                    completed = false;
                    break;
                }

                // A single root move may block the event loop until it either
                // finishes or reaches the hard search deadline; there is no
                // per-move time-slice, so no started work is thrown away.
                const move = candidate.move;
                const state = root.cloneState();
                const promotionChoice = candidate.promotionChoice !== undefined
                    ? candidate.promotionChoice
                    : this.getPromotionChoice(state, move, color);
                const core = state.applyMoveCore(
                    move.from.r, move.from.c,
                    move.to.r, move.to.c,
                    promotionChoice,
                    { trackRepetition: true });

                let score;
                if (state.status === 'checkmate') {
                    score = state.winner === color ? MATE : -MATE;
                } else if (state.status === 'stalemate' || state.status === 'repetition') {
                    score = 0;
                } else {
                    // A promotion is extended at the root on every path. In
                    // game search a check-giving root move is extended too, so
                    // forcing checks are searched at the same effective depth
                    // as inside the tree. `collectScores` keeps every root
                    // move at the same depth so review scores stay comparable
                    // (§17.14 / §18 ai-strengthening).
                    let rootExtension = 0;
                    if (core.isPromotion) rootExtension++;
                    if (!collectScores && core.opponentInCheck && rootExtension < MAX_EXTENSIONS) {
                        rootExtension++;
                    }

                    // `collectScores` needs independent, equally deep root
                    // scores: a shared TT lets earlier moves prime later ones.
                    if (collectScores) this.tt = new Map();

                    // Root is maximizing: the best score so far is a valid
                    // alpha bound for the remaining moves.
                    score = this.minimax(
                        state, depth - 1 + rootExtension,
                        collectScores ? -Infinity : iterationScore, Infinity,
                        color, state.turn, isHard, 1, core.opponentMoves, rootExtension
                    );
                }

                // minimax() reports an aborted search through searchAborted:
                // the partial score is meaningless and must not be recorded.
                if (this.searchAborted) {
                    completed = false;
                    break;
                }

                scoreByMove.set(candidate, score);
                if (iterationBest === null || score > iterationScore) {
                    iterationScore = score;
                    iterationBest = candidate;
                }
            }

            if (iterationBest && completed && !this.searchAborted) {
                bestCandidate = iterationBest;
                bestScore = iterationScore;
                depthCompleted = depth;
                previousIterationMs = Date.now() - iterationStart;

                // Exact per-move scores of the completed iteration. With root
                // alpha pruning a non-best score is only an upper bound, so
                // collectScores searches the root with a full window.
                if (collectScores) {
                    completedScores = [];
                    for (const [candidate, moveScore] of scoreByMove) {
                        completedScores.push({
                            move: candidate.move,
                            promotionChoice: candidate.promotionChoice,
                            score: moveScore
                        });
                    }
                    completedScores.sort((a, b) => b.score - a.score);
                }

                // Search the most promising root moves first at the next depth.
                rootCandidates.sort(
                    (a, b) => scoreByMove.get(b) - scoreByMove.get(a)
                );
            }

            if (!completed || this.searchAborted || Date.now() >= this.softDeadline) {
                // After an emergency abort, let the UI render a frame before
                // returning the move from the last completed depth.
                if (this.searchAborted) await this.yieldToEventLoop();
                break;
            }
        }

        // Review mode: the base root list is one candidate per legal move, so
        // iterative deepening keeps the same reached depth as before M13.
        // Every promotion is then expanded into type × active suit at that
        // exact depth with an independent table. A slice of the hard budget is
        // reserved for this expansion; the played choice is scored first
        // globally and the AI's base entry is kept, so a completed review
        // always has both even if the base root used the whole budget.
        if (collectScores && completedScores && depthCompleted > 0) {
            // Return the reserved slice to the expansion. The root either
            // completed its depth before this deadline or was cut short; in
            // both cases the already collected scores are valid at
            // `depthCompleted`.
            // The root may have aborted its last (incomplete) iteration after
            // recording the previous depth. That flag is stale for the
            // expansion; a real cancel re-fires in `timeUp()`.
            this.searchAborted = false;
            if (promotionReserveMs > 0) {
                this.searchDeadline = start + hardMs;
            }
            const hint = options.focusPromotion;
            const focus = hint && hint.type
                ? {
                    type: hint.type,
                    suit: hint.suit || null,
                    from: hint.from ? { r: hint.from.r, c: hint.from.c } : null,
                    to: hint.to ? { r: hint.to.r, c: hint.to.c } : null
                }
                : null;
            completedScores = this.expandPromotionScores(
                root, completedScores, depthCompleted, color, isHard, focus);
            if (completedScores[0]) {
                bestCandidate = {
                    move: completedScores[0].move,
                    promotionChoice: completedScores[0].promotionChoice
                };
                bestScore = completedScores[0].score;
            }
        }

        const finalMove = (bestCandidate && bestCandidate.move) ||
            orderedMoves[0] || legalMoves[0];
        if (finalMove) {
            // A review candidate carries its explicit choice (possibly an
            // underpromotion); the game path still lets the engine pick Q.
            const chosenPromotion = bestCandidate &&
                bestCandidate.promotionChoice !== undefined
                ? bestCandidate.promotionChoice
                : this.getPromotionChoice(source, finalMove, color);
            if (chosenPromotion) finalMove.promotionChoice = chosenPromotion;
        }

        this.lastStats = {
            difficulty,
            depthReached: this._maxPly,
            depthCompleted,
            nodes: this._searchNodes,
            timeMs: Date.now() - start,
            score: bestScore,
            aborted: this.searchAborted,
            promotionReserveMs
        };

        if (!finalMove) return null;

        // Metadata is opt-in: game callers (and the AI determinism tests) get
        // exactly the same move object shape as before, while the review
        // screen asks for stats/scores explicitly.
        if (collectScores || options.withStats === true) {
            finalMove.score = bestScore;
            finalMove.depthReached = this.lastStats.depthReached;
            finalMove.depthCompleted = depthCompleted;
            finalMove.nodes = this._searchNodes;
            finalMove.timeMs = this.lastStats.timeMs;
            finalMove.aborted = this.searchAborted;
        }
        if (collectScores) finalMove.scores = completedScores || [];

        this._shouldStop = null;
        return finalMove;
    }

    /**
     * Canonical order for the unpinned part of a visible-bank search deck.
     * Sorting by card values (not by the hidden deck indices) makes the seeded
     * shuffle independent of the real hidden order, and duplicates with the
     * same displayed values are interchangeable.
     */
    canonicalBankRemainder(cards) {
        const key = card => `${card.type || ''}|${card.suit || ''}|${card.squareColor || ''}`;
        return cards
            .map((card, index) => ({ card, index, key: key(card) }))
            .sort((a, b) => {
                if (a.key < b.key) return -1;
                if (a.key > b.key) return 1;
                return a.index - b.index;
            })
            .map(entry => entry.card);
    }

    /**
     * Builds the root search deck for `bankVisible: true`. The cards shown to
     * white and black are pinned in the only order consistent with the draw
     * rules (or a seeded random order when the rules allow both); everything
     * else is shuffled from a canonical order with the same seed.
     */
    buildVisibleBankDeck(state, seed) {
        const deck = state && Array.isArray(state.deck) ? state.deck : [];
        if (deck.length === 0) return [];
        const infoW = getBankDrawInfo(state, 'white');
        const infoB = getBankDrawInfo(state, 'black');
        if (!infoW || !infoB) return [];

        const pickRandomOrder = () => {
            if (seed === undefined || seed === null) return Math.random() < 0.5;
            return new SeededRng(seed).next() < 0.5;
        };

        if (infoW.index === infoB.index) {
            const pinned = deck[infoW.index];
            const remaining = deck.filter((card, index) => index !== infoW.index);
            const shuffled = this.shuffleDeck(
                this.canonicalBankRemainder(remaining), seed);
            return [...shuffled, pinned];
        }

        const cardW = deck[infoW.index];
        const cardB = deck[infoB.index];
        let whiteAbove;
        if (infoW.topForced && infoB.topForced) {
            // Two distinct cards cannot both be the top card; malformed state
            // fallback keeps the search deterministic without crashing.
            whiteAbove = pickRandomOrder();
        } else if (infoW.topForced) {
            whiteAbove = true;
        } else if (infoB.topForced) {
            whiteAbove = false;
        } else {
            const wInBlackMissing = !!cardW && Array.isArray(infoB.missingSuits) &&
                infoB.missingSuits.includes(cardW.suit);
            const bInWhiteMissing = !!cardB && Array.isArray(infoW.missingSuits) &&
                infoW.missingSuits.includes(cardB.suit);
            if (wInBlackMissing && !bInWhiteMissing) {
                // Black would draw white's card if it were above black's card.
                whiteAbove = false;
            } else if (bInWhiteMissing && !wInBlackMissing) {
                // White would draw black's card if it were above white's card.
                whiteAbove = true;
            } else {
                // Neither rule fixes the relative order (or an impossible
                // both-way conflict): choose it with the seeded RNG.
                whiteAbove = pickRandomOrder();
            }
        }

        const top = whiteAbove ? cardW : cardB;
        const under = whiteAbove ? cardB : cardW;
        const remaining = deck.filter((card, index) =>
            index !== infoW.index && index !== infoB.index);
        const shuffled = this.shuffleDeck(
            this.canonicalBankRemainder(remaining), seed);
        return [...shuffled, under, top];
    }

    /**
     * Fisher-Yates shuffle of a deck copy. A numeric seed makes benchmarks
     * reproducible; an omitted seed keeps the production randomness.
     */
    shuffleDeck(deck, seed) {
        const copy = [...deck];
        let rand;
        if (seed === undefined || seed === null) {
            rand = Math.random;
        } else {
            const rng = new SeededRng(seed);
            rand = () => rng.next();
        }
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    isPromotionMove(state, move, color) {
        const piece = state.board.getPiece(move.from.r, move.from.c);
        if (!piece || piece.type !== 'P') return false;
        return move.to.r === (color === 'white' ? 0 : 7);
    }

    historyKey(color, move) {
        const from = move.from.r * 8 + move.from.c;
        const to = move.to.r * 8 + move.to.c;
        return ((from * 64) + to) * 2 + (color === 'white' ? 0 : 1);
    }

    recordCutoff(ply, move, depth, color) {
        const killers = this.killers[ply] || (this.killers[ply] = []);
        if (!sameMove(killers[0], move)) {
            killers[1] = killers[0];
            killers[0] = move;
        }

        const key = this.historyKey(color, move);
        const bonus = Math.max(1, depth * depth);
        const next = this.history[key] + bonus;
        this.history[key] = next > 1000000 ? 1000000 : next;
    }

    /**
     * Orders moves:
     * TT move, killers, history, MVV-LVA captures, promotions, checks, pawn
     * advance, then the rest. Uses only board make/undo; it never clones the
     * state and never consumes the state RNG.
     */
    orderMoves(state, moves, color, isHard, ply = 0, ttMove = null) {
        const board = state.board;
        const oppColor = color === 'white' ? 'black' : 'white';
        const avgBank = state.deck.length
            ? state.deck.reduce((sum, c) => sum + (PIECE_VALUES[c.type] || 0), 0) / state.deck.length
            : 0;
        const killers = this.killers[ply] || [];
        const promoRank = color === 'white' ? 0 : 7;

        const scoredMoves = moves.map(m => {
            let priority = 0;
            const attacker = board.getPiece(m.from.r, m.from.c);
            const target = board.getPiece(m.to.r, m.to.c);

            if (ttMove && sameMove(m, ttMove)) {
                priority += 1000000;
            }
            if (sameMove(m, killers[0])) {
                priority += 900000;
            } else if (sameMove(m, killers[1])) {
                priority += 800000;
            }

            const history = this.history[this.historyKey(color, m)] || 0;
            priority += Math.min(history, 500000);

            if (m.isCapture && target) {
                const victimVal = PIECE_VALUES[target.type] || 100;
                const attackerVal = attacker ? (PIECE_VALUES[attacker.type] || 100) : 100;
                // The victim is replaced from the bank, so the net gain is
                // reduced by the average replacement value.
                priority += 100000 + (victimVal - avgBank) - attackerVal * 0.1;
            }

            if (attacker && attacker.type === 'P' && m.to.r === promoRank) {
                priority += 80000;
            }

            // Check priority: make/undo on the shared board, no clone.
            // Promotions: Q covers R/B checks, and N covers knight-only checks.
            if (attacker) {
                const captured = board.removePiece(m.to.r, m.to.c);
                board.removePiece(m.from.r, m.from.c);
                const isPromotion = attacker.type === 'P' && m.to.r === promoRank;
                let givesCheck = false;
                if (isPromotion) {
                    for (const promoType of ['Q', 'N']) {
                        board.setPiece(m.to.r, m.to.c, {
                            ...attacker, type: promoType, suit: null, squareColor: null
                        });
                        if (GameRules.isKingInCheck(board, oppColor)) {
                            givesCheck = true;
                            break;
                        }
                    }
                } else {
                    board.setPiece(m.to.r, m.to.c, attacker);
                    givesCheck = GameRules.isKingInCheck(board, oppColor);
                }
                board.removePiece(m.to.r, m.to.c);
                board.setPiece(m.from.r, m.from.c, attacker);
                if (captured) board.setPiece(m.to.r, m.to.c, captured);
                if (givesCheck) priority += 30000;
            }

            if (attacker && attacker.type === 'P') {
                const rankProgress = color === 'white' ? (7 - m.to.r) : m.to.r;
                priority += rankProgress * 15;
            }

            // Tiny random noise only in medium mode to vary play.
            if (!isHard) {
                priority += this.rand() * 20;
            }

            return { move: m, priority };
        });

        scoredMoves.sort((a, b) => b.priority - a.priority);
        return scoredMoves.map(sm => sm.move);
    }

    /**
     * Two independent 32-bit FNV-style hashes over the complete search state.
     * The deck is hashed in its current order because the draw order matters.
     */
    hashState(state) {
        let h1 = 0x811c9dc5;
        let h2 = 0x9e3779b9;

        const mix = (value) => {
            h1 = Math.imul(h1 ^ value, 16777619);
            h2 = Math.imul(h2 ^ value, 2246822519);
        };

        const grid = state.board.grid;
        for (let r = 0; r < 8; r++) {
            const row = grid[r];
            for (let c = 0; c < 8; c++) {
                const piece = row[c];
                if (!piece) continue;
                mix(1 + r * 8 + c);
                mix(TYPE_CODES[piece.type] || 7);
                mix(COLOR_CODES[piece.color] || 3);
                mix(SUIT_CODES[piece.suit] || 0);
                mix(SQUARE_CODES[piece.squareColor] || 0);
                mix(piece.hasMoved ? 1 : 0);
            }
        }

        mix(0xff);
        mix(state.turn === 'white' ? 1 : 2);
        mix(STATUS_CODES[state.status] || 0);
        mix(state.suitsReset ? 1 : 0);
        mix(state.suitsResolved ? 1 : 0);
        mix(state.pendingSuitOffer ? 1 : 0);
        mix(state.winner === 'white' ? 1 : state.winner === 'black' ? 2 : state.winner === 'draw' ? 3 : 0);

        for (let i = 0; i < state.deck.length; i++) {
            const card = state.deck[i];
            mix(2);
            mix(TYPE_CODES[card.type] || 7);
            mix(SUIT_CODES[card.suit] || 0);
            mix(SQUARE_CODES[card.squareColor] || 0);
        }

        mix(0xee);
        const whiteReserve = state.whiteReserve;
        for (let i = 0; i < whiteReserve.length; i++) {
            const piece = whiteReserve[i];
            mix(3);
            mix(TYPE_CODES[piece.type] || 7);
            mix(SUIT_CODES[piece.suit] || 0);
            mix(SQUARE_CODES[piece.squareColor] || 0);
        }
        mix(4);
        const blackReserve = state.blackReserve;
        for (let i = 0; i < blackReserve.length; i++) {
            const piece = blackReserve[i];
            mix(5);
            mix(TYPE_CODES[piece.type] || 7);
            mix(SUIT_CODES[piece.suit] || 0);
            mix(SQUARE_CODES[piece.squareColor] || 0);
        }

        mix(6);
        for (let i = 0; i < state.delayedSpawns.length; i++) {
            const delayed = state.delayedSpawns[i];
            mix(7);
            mix(delayed.player === 'white' ? 1 : 2);
            mix(TYPE_CODES[delayed.piece.type] || 7);
            mix(SUIT_CODES[delayed.piece.suit] || 0);
            mix(SQUARE_CODES[delayed.piece.squareColor] || 0);
        }

        // A position that can still reach threefold repetition is not
        // equivalent to one that cannot: the parent's score depends on the
        // repetition counters. Counts of 1 are covered by the ply horizon, so
        // only "hot" entries (>= 2) enter the key.
        const history = state.positionHistory || {};
        const hot = [];
        for (const key in history) {
            const count = history[key];
            if (count >= 2) hot.push([key, count]);
        }
        hot.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        const suffix = hot.length ? '|H' + JSON.stringify(hot) : '';

        // Spawn columns depend on the RNG state, so equal boards/decks with
        // different RNG states are not interchangeable TT entries.
        if (state.rng && typeof state.rng.state === 'number') {
            mix(state.rng.state >>> 0);
        }

        return h1.toString(36) + ':' + h2.toString(36) + suffix;
    }

    storeTT(key, depth, score, bound, bestMove, ply) {
        const existing = this.tt.get(key);
        if (existing && existing.depth > depth) return;

        if (this.tt.size >= TT_MAX_ENTRIES) {
            const oldest = this.tt.keys().next().value;
            if (oldest !== undefined) this.tt.delete(oldest);
        }
        this.tt.set(key, { depth, score, bound, bestMove, ply });
    }

    /**
     * Picks the promotion suit: the one the opponent currently has the most
     * material in. After a suit reset the promoted piece stays suitless.
     */
    getBestPromotionSuit(state, opponentColor) {
        if (state.suitsReset) return null;
        const suitScores = { spades: 10, clubs: 10, hearts: 10, diamonds: 10 };
        for (let r = 0; r < 8; r++) {
            for (let c = 0; c < 8; c++) {
                const piece = state.board.getPiece(r, c);
                if (piece && piece.color === opponentColor && piece.suit) {
                    suitScores[piece.suit] += PIECE_VALUES[piece.type] || 100;
                }
            }
        }
        let bestSuit = 'spades';
        let maxScore = -1;
        for (const [suit, score] of Object.entries(suitScores)) {
            if (score > maxScore) {
                maxScore = score;
                bestSuit = suit;
            }
        }
        return bestSuit;
    }

    /**
     * Returns { type: 'Q', suit } when the move promotes a pawn, otherwise null.
     */
    getPromotionChoice(state, move, color) {
        const piece = state.board.getPiece(move.from.r, move.from.c);
        if (!piece || piece.type !== 'P') return null;
        const promoRank = color === 'white' ? 0 : 7;
        if (move.to.r !== promoRank) return null;
        return {
            type: 'Q',
            suit: this.getBestPromotionSuit(state, color === 'white' ? 'black' : 'white')
        };
    }

    /**
     * Re-scores every promotion root move as type × active suit at the depth
     * the base iteration completed. All variants share one depth and one
     * budget; each is searched with a fresh table like the base root moves.
     * The played choice (from review) is scored first across *all* promotion
     * moves, then the remaining variants. The base entry of every promotion
     * is already exact at this depth and is kept, so the AI's own choice is
     * always present. If the hard deadline or a cancel stops the expansion,
     * the already scored same-depth variants are kept and the base entry
     * remains for anything unscored — no depth mixing (M13/D1–D3).
     */
    expandPromotionScores(root, completedScores, depth, color, isHard, focus = null) {
        const suits = root.suitsReset ? [null] : root.getActiveSuits();
        const promotions = [];
        const expanded = [];
        for (const entry of completedScores) {
            if (this.isPromotionMove(root, entry.move, color)) {
                promotions.push(entry);
            } else {
                expanded.push(entry);
            }
        }
        if (promotions.length === 0) return completedScores;

        const choiceKey = choice => `${choice.type}/${choice.suit || ''}`;
        const seenByEntry = new Map();
        const seenFor = entry => {
            let seen = seenByEntry.get(entry);
            if (!seen) {
                seen = new Set();
                seenByEntry.set(entry, seen);
            }
            return seen;
        };

        // Base entries are exact at `depth`; include them without paying for
        // the same search again. This also guarantees the AI's own choice.
        for (const entry of promotions) {
            const base = entry.promotionChoice || { type: 'Q', suit: null };
            const choice = { type: base.type, suit: base.suit || null };
            seenFor(entry).add(choiceKey(choice));
            expanded.push({
                move: entry.move,
                promotionChoice: choice,
                score: entry.score
            });
        }

        // The played promotion is the first *new* search, regardless of where
        // its root entry happened to land in the sorted base scores (D2).
        const focusEntry = focus
            ? (focus.from && focus.to
                ? promotions.find(entry => sameMove(entry.move, focus))
                : promotions[0])
            : null;
        const tasks = [];
        if (focusEntry && focus) {
            tasks.push({
                entry: focusEntry,
                choice: { type: focus.type, suit: focus.suit || null }
            });
        }
        for (const entry of promotions) {
            for (const type of ['Q', 'N', 'R', 'B']) {
                for (const suit of suits) {
                    tasks.push({ entry, choice: { type, suit } });
                }
            }
        }

        for (const task of tasks) {
            if (this.searchAborted) break;
            const seen = seenFor(task.entry);
            const key = choiceKey(task.choice);
            if (seen.has(key)) continue;
            seen.add(key);
            const score = this.scoreRootCandidate(
                root, task.entry.move, task.choice, depth, color, isHard);
            if (score === null) break;
            expanded.push({
                move: task.entry.move,
                promotionChoice: { type: task.choice.type, suit: task.choice.suit },
                score
            });
        }

        expanded.sort((a, b) => b.score - a.score);
        return expanded;
    }

    /**
     * One review (`collectScores`) root candidate at an already fixed depth:
     * apply, resolve terminal states, then mini-max. A promotion keeps the
     * same +1 root extension as the main loop; checks are never extended here
     * so every review root score stays at the same depth. `null` means the
     * search aborted.
     */
    scoreRootCandidate(root, move, promotionChoice, depth, color, isHard) {
        const state = root.cloneState();
        let core;
        try {
            core = state.applyMoveCore(
                move.from.r, move.from.c,
                move.to.r, move.to.c,
                promotionChoice,
                { trackRepetition: true });
        } catch (error) {
            return null;
        }
        if (state.status === 'checkmate') {
            return state.winner === color ? MATE : -MATE;
        }
        if (state.status === 'stalemate' || state.status === 'repetition') {
            return 0;
        }
        const rootExtension = core.isPromotion ? 1 : 0;
        this.searchAborted = false;
        this.tt = new Map();
        const score = this.minimax(
            state, depth - 1 + rootExtension,
            -Infinity, Infinity,
            color, state.turn, isHard, 1, core.opponentMoves, rootExtension
        );
        return this.searchAborted ? null : score;
    }

    /**
     * Yields to the event loop between root moves. Browsers use a zero-delay
     * timer; Node uses setImmediate, which avoids the 15 ms timer clamp of the
     * benchmark environment.
     */
    yieldToEventLoop() {
        if (typeof setImmediate === 'function') {
            return new Promise(resolve => setImmediate(resolve));
        }
        return new Promise(resolve => setTimeout(resolve, 0));
    }

    timeUp() {
        if (!this.searchDeadline) return false;
        if (this.searchAborted) return true;
        // External cancellation from the review screen. The callback is a
        // trivial flag read, so calling it on every probe is cheap.
        if (this._shouldStop && this._shouldStop()) {
            this.searchAborted = true;
            return true;
        }
        this._nodes++;
        if ((this._nodes & 127) !== 0) return false;
        if (Date.now() >= this.searchDeadline) {
            this.searchAborted = true;
            return true;
        }
        return false;
    }

    minimax(state, depth, alpha, beta, myColor, opponentColor, isHard, ply, prefetchedMoves = null, extensions = 0) {
        this._searchNodes++;
        if (ply > this._maxPly) this._maxPly = ply;

        if (state.status === 'checkmate') {
            return state.winner === myColor ? MATE - ply : -MATE + ply;
        }
        // A threefold repetition is a draw for search purposes: never treat it
        // as a material win.
        if (state.status === 'stalemate' || state.status === 'repetition') return 0;

        if (depth <= 0 || this.timeUp()) {
            return this.quiesce(
                state, alpha, beta, myColor, opponentColor,
                isHard, ply, 0, prefetchedMoves
            );
        }

        const currentColor = state.turn;
        const isMaximizing = currentColor === myColor;

        // Transposition table probe.
        const ttKey = this.useTT ? this.hashState(state) : null;
        const entry = this.useTT ? this.tt.get(ttKey) : null;
        let ttMove = null;
        if (entry) {
            ttMove = entry.bestMove;
            if (entry.depth >= depth) {
                let score = entry.score;
                if (score > MATE_THRESHOLD || score < -MATE_THRESHOLD) {
                    // A win found later is cheaper; a loss found later is
                    // closer to zero. The correction sign therefore depends
                    // on the side of the mate score.
                    score += score > 0 ? entry.ply - ply : ply - entry.ply;
                }
                if (entry.bound === 'exact') return score;
                if (entry.bound === 'lower') {
                    if (score >= beta) return score;
                    if (score > alpha) alpha = score;
                } else if (entry.bound === 'upper') {
                    if (score <= alpha) return score;
                    if (score < beta) beta = score;
                }
            }
        }

        const alphaOrig = alpha;
        const betaOrig = beta;
        const legalMoves = prefetchedMoves ||
            GameRules.getAllLegalMoves(state.board, currentColor);

        if (legalMoves.length === 0) {
            // Fallback for manually assembled states whose status was not
            // updated by applyMoveCore().
            if (state.status === 'checkmate') {
                return state.winner === myColor ? MATE - ply : -MATE + ply;
            }
            if (state.status === 'stalemate') return 0;
            return GameRules.isKingInCheck(state.board, currentColor)
                ? (isMaximizing ? -MATE + ply : MATE - ply)
                : 0;
        }

        const orderedMoves = this.orderMoves(
            state, legalMoves, currentColor, isHard, ply, ttMove
        );

        let bestEval = isMaximizing ? -Infinity : Infinity;
        let bestMove = null;

        for (const move of orderedMoves) {
            if (this.timeUp()) {
                // The root discards an aborted iteration, so the value here is
                // never used for the final move.
                return this.evaluateState(state, myColor, opponentColor, isHard);
            }

            const next = state.cloneState();
            const promotionChoice = this.getPromotionChoice(next, move, currentColor);
            const core = next.applyMoveCore(
                move.from.r, move.from.c,
                move.to.r, move.to.c,
                promotionChoice,
                { trackRepetition: true });

            let evaluation;
            if (next.status === 'checkmate') {
                evaluation = next.winner === myColor ? MATE - (ply + 1) : -MATE + (ply + 1);
            } else if (next.status === 'stalemate' || next.status === 'repetition') {
                evaluation = 0;
            } else {
                // Check and promotion extensions, capped per line.
                let extension = 0;
                let nextExtensions = extensions;
                if (extensions < MAX_EXTENSIONS) {
                    if (core.isPromotion) extension++;
                    if (core.opponentInCheck && extensions + extension < MAX_EXTENSIONS) {
                        extension++;
                    }
                    nextExtensions = extensions + extension;
                }

                evaluation = this.minimax(
                    next, depth - 1 + extension, alpha, beta,
                    myColor, opponentColor, isHard, ply + 1,
                    core.opponentMoves, nextExtensions
                );
            }

            if (isMaximizing) {
                if (evaluation > bestEval) {
                    bestEval = evaluation;
                    bestMove = move;
                }
                if (bestEval > alpha) alpha = bestEval;
                if (alpha >= beta) {
                    this.recordCutoff(ply, move, depth, currentColor);
                    break;
                }
            } else {
                if (evaluation < bestEval) {
                    bestEval = evaluation;
                    bestMove = move;
                }
                if (bestEval < beta) beta = bestEval;
                if (beta <= alpha) {
                    this.recordCutoff(ply, move, depth, currentColor);
                    break;
                }
            }
        }

        if (!this.searchAborted && this.useTT) {
            let bound = 'exact';
            if (bestEval <= alphaOrig) bound = 'upper';
            else if (bestEval >= betaOrig) bound = 'lower';
            this.storeTT(ttKey, depth, bestEval, bound, bestMove, ply);
        }

        return bestEval;
    }

    /**
     * Quiescence search: resolves forced captures and promotions (and every
     * legal reply while in check) before evaluating a leaf. Check replies are
     * never ended with a calm stand-pat: past the normal horizon they use the
     * separate `checkDepth` limit, and at that absolute limit the returned
     * static score carries an explicit penalty for the side in check.
     */
    quiesce(state, alpha, beta, myColor, opponentColor, isHard, ply, qdepth, prefetchedMoves = null, checkDepth = 0) {
        this._searchNodes++;
        if (ply > this._maxPly) this._maxPly = ply;

        if (state.status === 'checkmate') {
            return state.winner === myColor ? MATE - ply : -MATE + ply;
        }
        if (state.status === 'stalemate' || state.status === 'repetition') return 0;

        const standPat = this.evaluateState(state, myColor, opponentColor, isHard);
        const maximizing = state.turn === myColor;
        const inCheck = GameRules.isKingInCheck(state.board, state.turn);
        const checkPenalized = () => maximizing
            ? standPat - Q_CHECK_PENALTY
            : standPat + Q_CHECK_PENALTY;

        // A side in check cannot "stand pat".
        if (!inCheck) {
            if (maximizing) {
                if (standPat >= beta) return beta;
                if (standPat > alpha) alpha = standPat;
            } else {
                if (standPat <= alpha) return alpha;
                if (standPat < beta) beta = standPat;
            }
        }

        const maxQDepth = isHard ? MAX_QDEPTH_HARD : MAX_QDEPTH_MEDIUM;
        const maxCheckDepth = isHard ? MAX_QCHECK_HARD : MAX_QCHECK_MEDIUM;
        const pastQDepth = qdepth >= maxQDepth;
        const checkLimitReached = pastQDepth && checkDepth >= maxCheckDepth;

        // Outside check the normal quiescence horizon still ends the search.
        if (pastQDepth && !inCheck) return standPat;
        if (!inCheck && this.timeUp()) return standPat;

        const currentColor = state.turn;
        const legalMoves = prefetchedMoves ||
            GameRules.getAllLegalMoves(state.board, currentColor);

        // Mate/stalemate is detected before the check limit: a side in check
        // with no legal moves must never be scored as a penalised stand-pat.
        if (legalMoves.length === 0) {
            return inCheck
                ? (maximizing ? -MATE + ply : MATE - ply)
                : 0;
        }

        // Under check, forced replies continue past the normal horizon up to
        // the separate check-depth limit. At that absolute limit (or on a
        // timeout under check) the static score keeps an explicit penalty for
        // the side in check — never the calm stand-pat value.
        if (inCheck && (checkLimitReached || this.timeUp())) return checkPenalized();

        // In check every legal answer is a forced continuation; otherwise
        // only captures and promotions are considered.
        const candidates = inCheck
            ? legalMoves
            : legalMoves.filter(move => move.isCapture ||
                this.isPromotionMove(state, move, currentColor));

        if (candidates.length === 0) return inCheck ? checkPenalized() : standPat;

        const ordered = this.orderMoves(state, candidates, currentColor, isHard, ply, null);
        let best = inCheck ? (maximizing ? -Infinity : Infinity) : standPat;
        const nextCheckDepth = pastQDepth ? checkDepth + 1 : 0;

        for (const move of ordered) {
            if (this.timeUp()) {
                if (best === Infinity || best === -Infinity) return checkPenalized();
                return best;
            }

            const victim = state.board.getPiece(move.to.r, move.to.c);

            // Delta pruning: a capture that cannot improve the current alpha
            // is skipped. Only safe for the side that maximizes the score.
            if (maximizing && !inCheck && victim) {
                const gain = PIECE_VALUES[victim.type] || 0;
                if (standPat + gain + Q_DELTA < alpha) continue;
            }

            const next = state.cloneState();
            const promotionChoice = this.getPromotionChoice(next, move, currentColor);
            const core = next.applyMoveCore(
                move.from.r, move.from.c,
                move.to.r, move.to.c,
                promotionChoice,
                { trackRepetition: true });

            let score;
            if (next.status === 'checkmate') {
                score = next.winner === myColor ? MATE - (ply + 1) : -MATE + (ply + 1);
            } else if (next.status === 'stalemate' || next.status === 'repetition') {
                score = 0;
            } else {
                score = this.quiesce(
                    next, alpha, beta, myColor, opponentColor,
                    isHard, ply + 1, qdepth + 1, core.opponentMoves, nextCheckDepth
                );
            }

            if (maximizing) {
                if (score > best) best = score;
                if (best > alpha) alpha = best;
            } else {
                if (score < best) best = score;
                if (best < beta) beta = best;
            }
            if (alpha >= beta) break;
        }

        return best;
    }

    /**
     * Full-state evaluation: board heuristic plus reserves and delayed spawns.
     * The bank itself is neutral (it serves both sides); its effect is already
     * modelled by the real capture simulation.
     */
    evaluateState(state, myColor, opponentColor, isHard) {
        let score = this.evaluateBoard(state.board, myColor, opponentColor, isHard);

        const sign = myColor === 'white' ? 1 : -1;
        const reserveValue = list => list.reduce(
            (sum, p) => sum + (PIECE_VALUES[p.type] || 0), 0
        );

        score += sign * RESERVE_WEIGHT * (
            reserveValue(state.whiteReserve) - reserveValue(state.blackReserve)
        );

        // A full reserve blocks reinforcements behind the base rank.
        const overcrowding = list => Math.max(0, list.length - 3) * 15;
        score -= sign * (
            overcrowding(state.whiteReserve) - overcrowding(state.blackReserve)
        );

        const delayedValue = player => state.delayedSpawns
            .filter(d => d.player === player)
            .reduce((sum, d) => sum + (PIECE_VALUES[d.piece.type] || 0), 0);

        score += sign * DELAYED_WEIGHT * (
            delayedValue('white') - delayedValue('black')
        );

        return score;
    }

    /**
     * Basic king safety: distance from the home rank, centre exposure, a small
     * shield bonus and an open-file penalty. Deliberately cheap so it can run
     * at every leaf.
     */
    kingSafetyScore(board, color, kingPos) {
        if (!kingPos) return 0;
        const homeRow = color === 'white' ? 7 : 0;
        let score = 0;

        score -= Math.abs(kingPos.r - homeRow) * 4;
        if (Math.abs(kingPos.c - 3.5) < 1.5) score -= 8;

        let shield = 0;
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0) continue;
                const piece = board.getPiece(kingPos.r + dr, kingPos.c + dc);
                if (piece && piece.color === color && piece.type !== 'K') shield++;
            }
        }
        score += Math.min(shield, 4) * 10;

        let ownPawnOnFile = false;
        for (let r = 0; r < 8; r++) {
            const piece = board.getPiece(r, kingPos.c);
            if (piece && piece.color === color && piece.type === 'P') {
                ownPawnOnFile = true;
                break;
            }
        }
        if (!ownPawnOnFile) score -= 12;

        return score;
    }

    /**
     * Pawn structure: doubled and isolated pawns are a small liability, a
     * passed pawn is an asset (pawns often promote in this game).
     */
    pawnStructureScore(ownPieces, color, enemyPieces) {
        const ownPawns = ownPieces.filter(p => p.piece.type === 'P');
        const enemyPawns = enemyPieces.filter(p => p.piece.type === 'P');
        if (ownPawns.length === 0) return 0;

        const files = new Array(8).fill(0);
        for (const pawn of ownPawns) files[pawn.c]++;

        let score = 0;
        for (let file = 0; file < 8; file++) {
            if (files[file] > 1) score -= (files[file] - 1) * 10;
        }

        const direction = color === 'white' ? -1 : 1;
        for (const pawn of ownPawns) {
            const isolated = files[pawn.c - 1] === undefined || files[pawn.c - 1] === 0;
            const isolatedRight = files[pawn.c + 1] === undefined || files[pawn.c + 1] === 0;
            if (isolated && isolatedRight) score -= 6;

            let blocked = false;
            for (const enemy of enemyPawns) {
                if (Math.abs(enemy.c - pawn.c) > 1) continue;
                const ahead = direction < 0
                    ? enemy.r < pawn.r
                    : enemy.r > pawn.r;
                if (ahead) {
                    blocked = true;
                    break;
                }
            }
            if (!blocked) score += 12;
        }

        return score;
    }

    /**
     * Board heuristic evaluation function.
     *
     * Both levels get material, centre control, pawn advancement and basic
     * king safety. Hard ensures the score is strictly zero-sum: every term is
     * evaluated for each side with the same function and the opponent's value
     * is subtracted, so `evaluateState(pos, white, black) ==
     * -evaluateState(pos, black, white)` up to floating point.
     */
    evaluateBoard(board, myColor, opponentColor, isHard) {
        let score = 0;
        const piecesByColor = { white: [], black: [] };
        const kings = { white: null, black: null };
        const grid = board.grid;

        for (let r = 0; r < 8; r++) {
            const row = grid[r];
            for (let c = 0; c < 8; c++) {
                const piece = row[c];
                if (!piece) continue;

                const val = PIECE_VALUES[piece.type] || 0;
                const positionalBonus = CENTER_BONUS[r * 8 + c];

                let advanceBonus = 0;
                if (piece.type === 'P') {
                    advanceBonus = piece.color === 'white'
                        ? WHITE_PAWN_ADVANCE[r]
                        : BLACK_PAWN_ADVANCE[r];
                }

                const totalVal = val + positionalBonus + advanceBonus;
                if (piece.color === myColor) score += totalVal;
                else score -= totalVal;
                piecesByColor[piece.color].push({ piece, r, c, val });
                if (piece.type === 'K') kings[piece.color] = { r, c };
            }
        }

        // King safety (both levels). The king value itself cancels out; the
        // separate term only models structure and exposure.
        score += this.kingSafetyScore(board, myColor, kings[myColor]);
        score -= this.kingSafetyScore(board, opponentColor, kings[opponentColor]);

        // No flat `±150` for a check: Chess Durak has no material value for
        // tempo, and quiescence already expands every check, so the bonus
        // rarely reached a leaf. It only skewed the root ordering.
        if (!isHard) return score;

        // ANALYTICAL MODE (Hard): one pass per side over pseudo-legal moves.
        // Every term is computed by the same helper for both colors and then
        // subtracted, which makes the hard evaluation zero-sum by construction.
        const moveR = this._moveR;
        const moveC = this._moveC;
        const moveCap = this._moveCap;
        const evaluateSide = (color) => {
            const oppColor = color === 'white' ? 'black' : 'white';
            const ownPieces = piecesByColor[color];
            const oppPieces = piecesByColor[oppColor];
            const oppKing = kings[oppColor];
            const oppAt = new Array(64).fill(-1);
            for (let i = 0; i < oppPieces.length; i++) {
                oppAt[oppPieces[i].r * 8 + oppPieces[i].c] = i;
            }

            let mobility = 0;
            let capturePressure = 0;
            let kingPressure = 0;
            for (const ownP of ownPieces) {
                const nMoves = GameRules.fillPseudoLegalMoves(
                    board, ownP.r, ownP.c, moveR, moveC, moveCap
                );
                mobility += nMoves;
                for (let i = 0; i < nMoves; i++) {
                    const mr = moveR[i];
                    const mc = moveC[i];
                    if (moveCap[i] === 1) {
                        const targetIndex = oppAt[mr * 8 + mc];
                        if (targetIndex !== -1) {
                            const target = oppPieces[targetIndex];
                            if (target.piece.type !== 'K') {
                                capturePressure += target.val * 0.6;
                            }
                        }
                    }
                    if (oppKing) {
                        const dist = Math.abs(mr - oppKing.r) + Math.abs(mc - oppKing.c);
                        if (dist <= 2) kingPressure += (3 - dist);
                    }
                }
            }
            return { mobility, capturePressure, kingPressure };
        };

        const mine = evaluateSide(myColor);
        const theirs = evaluateSide(opponentColor);
        score += mine.capturePressure - theirs.capturePressure;
        score += (mine.kingPressure - theirs.kingPressure) * 3;

        // Mobility difference, capped so it never dominates material.
        const mobility = (mine.mobility - theirs.mobility) * 2;
        score += Math.max(-60, Math.min(60, mobility));

        // Pawn structure.
        score += this.pawnStructureScore(
            piecesByColor[myColor], myColor, piecesByColor[opponentColor]
        );
        score -= this.pawnStructureScore(
            piecesByColor[opponentColor], opponentColor, piecesByColor[myColor]
        );

        return score;
    }
}

/**
 * Chess Durak — typical post-game review messages.
 *
 * The catalogue is intentionally independent from the review controller:
 * callers pass the finished analysis record and the compact situation context
 * (or `null` when the context cannot be reconstructed). The selector is pure
 * and never changes the record or runs a search.
 */
/** 27 approved message templates under stable keys. */
const REVIEW_MESSAGES = Object.freeze({
    'best-quiet':
        'Вы выбрали лучший ход: анализ не нашёл более сильного продолжения, и оценка позиции не ухудшилась.',
    'best-check':
        'Шах оказался лучшим ходом: он вынуждает соперника отвечать и сохраняет за вами инициативу.',
    'best-check-defense':
        'В шахе вы нашли лучший ответ: угроза королю устранена, а оценка позиции не упала.',
    'best-capture':
        'Взятие — лучший ход в этой позиции: вы забираете материал, и оценка позиции не снижается.',
    'best-promotion':
        'Превращение пешки — лучший ход: новая фигура сразу усиливает вашу позицию.',
    'only-legal':
        'У вас не было выбора: это единственный легальный ход. Если позиция плоха, ошибка допущена раньше.',
    'mate-found':
        'Вы нашли форсированный мат: соперник не может избежать мата даже при лучшей защите.',
    'missed-mate':
        'У вас был форсированный мат, но этот ход его упускает. Ищите шахи и ходы, которые отнимают у короля соперника последние поля для защиты.',
    'mate-unavoidable':
        'Мат уже был неизбежен: даже лучший ход не спасал партию. Решающую ошибку стоит искать в предыдущих ходах, а не в этом.',
    'mated-in-1':
        'После этого хода соперник сразу ставит мат. Лучшая альтернатива ещё оставляла защиту — перед ходом стоило проверить все ответы-шахи соперника.',
    'mated-forced':
        'Этот ход позволяет сопернику форсированно заматовать. Другой ход ещё давал защиту — ищите способ прикрыть короля или перехватить инициативу.',
    'near-best':
        'Ход почти оптимален: он уступает лучшему примерно на {потеря} пешки. Для практической партии это хороший выбор.',
    good:
        'Ход неплохой, но не лучший: потеря — около {потеря} пешки. При случае сравните его с лучшей альтернативой.',
    inaccuracy:
        'Неточность: ход ухудшает позицию примерно на {потеря} пешки. Позиция не проиграна, но сопернику становится легче играть.',
    mistake:
        'Серьёзная ошибка: оценка ухудшается примерно на {потеря} пешки. Проверьте, какую угрозу соперника вы не учли перед ходом.',
    blunder:
        'Грубая ошибка: ход резко меняет оценку, потеря — около {потеря} пешки. В таких моментах полезно ещё раз проверить все шахи, взятия и угрозы соперника.',
    'bad-check-defense':
        'В шахе этот ответ уступает лучшему: потеря — около {потеря} пешки. Сначала важно устранить угрозу королю, а уже потом думать о материальной выгоде.',
    'bad-capture':
        'Взятие не оправдало себя: после него соперник получает более сильный ответ, и оценка позиции падает. Не каждое взятие выгодно — считайте размен до конца.',
    'hang-pawn':
        'Ход оставляет пешку под боем: соперник может выиграть её без равноценной компенсации. Иногда пешку отдают ради темпа, но здесь это ухудшило позицию.',
    'hang-minor':
        'Под боем осталась лёгкая фигура — {фигура}. Соперник может выиграть её или получить материальный перевес; проверьте, чем прикрыть фигуру или куда её отвести.',
    'hang-rook':
        'Ладья осталась под боем: соперник может выиграть её с выгодой для себя. Проверьте, чем прикрыть ладью или куда её отвести, — тяжёлые фигуры нельзя оставлять без защиты.',
    'hang-queen':
        'Ферзь оказался под боем — это самая тяжёлая потеря. Соперник может забрать его и получить решающий перевес; проверьте, была ли у ферзя безопасная клетка или защита.',
    'missed-capture':
        'Вы не использовали доступное взятие, хотя лучший ход начинался именно с него. Проверьте, какие фигуры соперника остались без защиты или доступны для выгодного размена.',
    'missed-check':
        'Лучший ход начинался с шаха: он заставлял соперника отвечать и не давал перехватить инициативу. Проверяйте форсирующие продолжения — шахи, взятия и угрозы мата.',
    'missed-promotion':
        'В позиции было доступно превращение пешки, но ход выбран иначе. Превращение — сильный ресурс: проверьте, не упускаете ли вы новую фигуру.',
    'imperfect-promotion':
        'Пешка превращена, но лучший ход был другим. Превращение стоит отложить, если оно не решает главную задачу — например, не отражает угрозу соперника.',
    'lost-win':
        'До хода перевес был на вашей стороне, но этот ход его упускает. Сравните его с лучшей альтернативой: возможно, стоило сыграть активнее или, наоборот, надёжнее.'
});
const REVIEW_MESSAGE_KEYS = Object.freeze(Object.keys(REVIEW_MESSAGES));

const BAD_BADGES = new Set(['inaccuracy', 'mistake', 'blunder']);
const KNOWN_BADGES = new Set([
    'best', 'near-best', 'good', 'inaccuracy', 'mistake', 'blunder',
    'mate', 'mate-in', 'missed-mate', 'mated'
]);
const HANG_KEYS = Object.freeze({
    Q: 'hang-queen',
    R: 'hang-rook',
    N: 'hang-minor',
    B: 'hang-minor',
    P: 'hang-pawn'
});

function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}

const CONTEXT_KEYS = Object.freeze([
    'legalCount', 'bestIsPromotion', 'playedIsPromotion',
    'bestCapture', 'playedCapture', 'allowsMateIn1',
    'opponentImmediateGain'
]);

/** An empty/foreign object is not a reconstructed situation context. */
function isSituationContext(context) {
    if (!context || typeof context !== 'object') return false;
    return CONTEXT_KEYS.some(key =>
        Object.prototype.hasOwnProperty.call(context, key));
}

/** Same two-decimal pawn format as `formatLoss()` in review.js. */
function formatLossValue(loss) {
    if (!isFiniteNumber(loss)) return '—';
    if (loss >= MATE_THRESHOLD) return 'мат';
    return (loss / 100).toFixed(2);
}

function minorPieceName(type) {
    if (type === 'N') return 'конь';
    if (type === 'B') return 'слон';
    return 'фигура';
}

/**
 * Chooses the message key from the approved cascade (first match wins).
 * Returns `null` for a pending/error/unknown record, for an exact best move
 * whose context is missing, and for any other case where no safe message can
 * be chosen. A missing context still allows badge-only messages.
 */
function selectReviewMessageKey(record, context = null) {
    if (!record || typeof record !== 'object' || record.error) return null;
    const badge = record.badge;
    if (!KNOWN_BADGES.has(badge)) return null;

    const bestScore = isFiniteNumber(record.bestScore) ? record.bestScore : null;
    const playedScore = isFiniteNumber(record.playedScore) ? record.playedScore : null;
    const loss = isFiniteNumber(record.loss) ? record.loss : null;
    const bad = BAD_BADGES.has(badge);
    const hasContext = isSituationContext(context);

    // 1–5. Mate situations take precedence over every other situation.
    if (badge === 'mate' || badge === 'mate-in') return 'mate-found';
    if (badge === 'missed-mate') return 'missed-mate';
    if (badge === 'mated') {
        if (bestScore !== null && bestScore <= -MATE_THRESHOLD) {
            return 'mate-unavoidable';
        }
        if (bestScore !== null && bestScore > -MATE_THRESHOLD &&
            hasContext && context.allowsMateIn1 === true) {
            return 'mated-in-1';
        }
        return 'mated-forced';
    }

    if (!hasContext) {
        // Badge-only messages remain available without a reconstructed context.
        if (badge === 'near-best' || badge === 'good' || bad) return badge;
        return null;
    }

    const gain = context.opponentImmediateGain;
    const victimType = gain && gain.victimType;

    // 6. The only legal move is more specific than any quality message.
    if (context.legalCount === 1) return 'only-legal';

    // 7–9. Promotions.
    if (badge === 'best' && context.bestIsPromotion === true) return 'best-promotion';
    if (badge !== 'best' && context.playedIsPromotion === true) return 'imperfect-promotion';
    if (bad && loss !== null && loss > 90 &&
        context.bestIsPromotion === true && context.playedIsPromotion !== true) {
        return 'missed-promotion';
    }

    // 10–13. Context-specific and generic exact best moves.
    if (badge === 'best') {
        if (record.inCheckBefore === true) return 'best-check-defense';
        if (context.bestCapture === true) return 'best-capture';
        if (record.bestGivesCheck === true) return 'best-check';
        return 'best-quiet';
    }

    // 14–15. Near-best and good moves only have the promotion exception above.
    if (badge === 'near-best') return 'near-best';
    if (badge === 'good') return 'good';
    if (!bad) return null;

    // 16–21. Bad moves: concrete reason first, then missed chances, then the
    // generic quality text in step 22.
    if (record.inCheckBefore === true) return 'bad-check-defense';
    if (context.playedCapture === true) return 'bad-capture';
    if (gain && HANG_KEYS[victimType]) return HANG_KEYS[victimType];
    if (context.bestCapture === true && context.playedCapture !== true) {
        return 'missed-capture';
    }
    if (record.bestGivesCheck === true && record.givesCheck !== true) {
        return 'missed-check';
    }
    if (bestScore !== null && playedScore !== null &&
        bestScore > 100 && playedScore <= 0) {
        return 'lost-win';
    }
    return badge;
}

/** Replaces `{потеря}` and `{фигура}` in a selected template. */
function formatReviewMessage(key, record = {}, context = null) {
    const template = REVIEW_MESSAGES[key];
    if (!template) return null;
    const lossText = formatLossValue(record && record.loss);
    const gain = context && context.opponentImmediateGain;
    const pieceText = minorPieceName(gain && gain.victimType);
    return template
        .replace(/\{потеря\}/g, lossText)
        .replace(/\{фигура\}/g, pieceText);
}

/**
 * Selects and formats one message for a finished analysis record. The caller
 * escapes the returned text before inserting it into HTML.
 */
function reviewMessageFor(record, context = null) {
    const key = selectReviewMessageKey(record, context);
    if (!key) return null;
    return formatReviewMessage(key, record, context);
}

/**
 * Chess Durak — post-game review.
 *
 * The module builds a compact, immutable copy of a finished game, analyses the
 * selected half-moves with the existing `ChessDurakAI` and renders a review
 * dock: a move timeline with quality badges, navigation and a best-move arrow.
 *
 * Everything is computed locally; nothing is persisted and no Web Worker is
 * used, so the screen keeps working from `file://`.
 */
/** Hard limit of half-moves kept in a review session (spec §5.2). */
const REVIEW_MAX_PLIES = 300;

/**
 * The review uses the same search profile as gameplay hard: one shared object
 * (maxDepth 4, softMs 1500, hardMs 2000). The fair-bank seed is derived from
 * the visible position inside `findBestMove()` and root check/promotion
 * extensions are active, so analysis and gameplay evaluate the position with
 * the same search instead of a slower full-width `collectScores` pass.
 */
const REVIEW_PROFILE = HARD_SEARCH_PROFILE;

/**
 * Extra time for one retry of the played-move search. A dense reply position
 * can hit the hard deadline even though the played reference is the only
 * missing value; the retry then finishes the same depth (M13/D8). The normal
 * profile stays 1500/3000.
 */
const PLAYED_RETRY_MS = 1500;

/** Quality badges (spec §4.3). Icons never rely on colour alone. */
const REVIEW_BADGES = Object.freeze({
    best: { key: 'best', icon: '★', label: 'Лучший ход' },
    'near-best': { key: 'near-best', icon: '☆', label: 'Один из лучших ходов' },
    good: { key: 'good', icon: '✓', label: 'Хороший ход' },
    inaccuracy: { key: 'inaccuracy', icon: '?!', label: 'Неточность' },
    mistake: { key: 'mistake', icon: '?', label: 'Ошибка' },
    blunder: { key: 'blunder', icon: '??', label: 'Грубая ошибка' },
    mate: { key: 'mate', icon: '#', label: 'Мат' },
    'mate-in': { key: 'mate-in', icon: '#', label: 'Мат в N' },
    'missed-mate': { key: 'missed-mate', icon: '#', label: 'Упущен мат' },
    mated: { key: 'mated', icon: '#', label: 'Мат соперника' },
    pending: { key: 'pending', icon: '…', label: 'Анализ не готов' },
    error: { key: 'error', icon: '—', label: 'Не удалось посчитать' }
});

/**
 * Scores are centipawns, often fractional after evaluation. A move whose
 * score (and root entry) matches the best within this tolerance counts as
 * the exact best move; a different move with a small loss (<= 30) gets the
 * distinct `near-best` badge instead of «Лучший ход».
 */
const REVIEW_BEST_EPSILON = 1e-6;

const FILES = 'abcdefgh';

/* ==========================================================================
   Pure helpers (exported for tests/review-test.js)
   ========================================================================== */

function plural(n, one, few, many) {
    const n10 = n % 10;
    const n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
}

/** «3 полухода», «1 полуход», «5 полуходов» — the spec's Russian plural. */
function pliesLabel(count) {
    return `${count} ${plural(count, 'полуход', 'полухода', 'полуходов')}`;
}

/**
 * Loss for the move card. Scores are stored in centipawns but displayed in
 * pawns (matching `formatScore`), so «407 cp» becomes «4.07».
 */
function formatLoss(cp) {
    if (!Number.isFinite(cp)) return '—';
    if (cp >= MATE_THRESHOLD) return 'мат';
    return (cp / 100).toFixed(2);
}

/**
 * ETA in milliseconds: average of the last five measured moves times the
 * remaining count. Before the first measurement 2.5 s/move is used — the
 * measured average of a real review pass (2.5–3 s), not the optimistic 2 s.
 */
function estimateEta(durations, done, total) {
    const remaining = Math.max(0, total - done);
    if (remaining === 0) return 0;
    if (!Array.isArray(durations) || durations.length === 0) {
        return 2500 * remaining;
    }
    const sample = durations.slice(-Math.min(5, durations.length));
    const avg = sample.reduce((sum, value) => sum + value, 0) / sample.length;
    return Math.max(0, avg) * remaining;
}

/** Human ETA: seconds below 30, then five-second steps, then whole minutes. */
function formatEta(ms) {
    if (!Number.isFinite(ms)) return '';
    const seconds = Math.max(1, Math.round(ms / 1000));
    if (seconds < 30) {
        return `Осталось примерно ${seconds} ${plural(seconds, 'секунда', 'секунды', 'секунд')}`;
    }
    const rounded = Math.max(30, Math.round(seconds / 5) * 5);
    if (rounded < 60) {
        return `Осталось примерно ${rounded} ${plural(rounded, 'секунда', 'секунды', 'секунд')}`;
    }
    const minutes = Math.max(1, Math.round(rounded / 60));
    return `Осталось примерно ${minutes} ${plural(minutes, 'минута', 'минуты', 'минут')}`;
}

/**
 * Half-moves to mate encoded in a mate score: `MATE − |score|` (§17.11).
 * Returns `null` when the score is not a mate score at all.
 */
function mateDistance(score) {
    if (!Number.isFinite(score) || Math.abs(score) < MATE_THRESHOLD) return null;
    return Math.max(0, MATE - Math.abs(score));
}

/**
 * Moves of the mating side until mate: `max(1, ceil(d / 2))` (§17.11).
 * `0` when the score is not a mate score.
 */
function mateInMoves(score) {
    const distance = mateDistance(score);
    if (distance === null) return 0;
    return Math.max(1, Math.ceil(distance / 2));
}

/** The `N` for «мат в N», or 0 when the base wording is shorter/clearer. */
function mateMovesForLabel(score) {
    const distance = mateDistance(score);
    if (distance === null || distance <= 1 || distance > 20) return 0;
    return Math.max(1, Math.ceil(distance / 2));
}

/**
 * Maps a score loss to a badge. Mate scores bypass the centipawn thresholds
 * and are split by distance: an immediate mate, a forced mate in N, a missed
 * mate and the opponent's forced mate read differently (§17.11).
 *
 * `exactBest` is the result of comparing the played root move (squares and
 * promotion type+suit) with every top-scoring root move. When omitted, only
 * a numerically equal score is treated as best (keeps the pure helper useful
 * for direct score tests); a different move that loses 1–30 cp is
 * `near-best`, never «Лучший ход».
 */
function classifyReview(loss, bestScore, playedScore, exactBest = null) {
    const playedDistance = mateDistance(playedScore);
    const bestDistance = mateDistance(bestScore);
    // Positive mate score = the mover mates; a negative one means the
    // opponent forces mate, which must never read as «Мат» (§17.11).
    if (playedDistance !== null && playedScore > 0) {
        return playedDistance <= 1 ? REVIEW_BADGES.mate : REVIEW_BADGES['mate-in'];
    }
    if (bestDistance !== null) {
        return bestScore > 0 ? REVIEW_BADGES['missed-mate'] : REVIEW_BADGES.mated;
    }
    if (playedDistance !== null) return REVIEW_BADGES.mated;
    if (!Number.isFinite(loss)) return REVIEW_BADGES.error;
    // «Лучший ход» is reserved for the exact best move: the played root move
    // must match a top-scoring root entry (squares + promotion) and lose at
    // most an epsilon. Any other move, even with a tiny 1–30 cp loss and an
    // equal-looking score, is only one of the best moves — never «Лучший ход».
    if ((exactBest === true && loss <= REVIEW_BEST_EPSILON) ||
        (exactBest === null && loss <= REVIEW_BEST_EPSILON)) {
        return REVIEW_BADGES.best;
    }
    if (loss <= 30) return REVIEW_BADGES['near-best'];
    if (loss <= 90) return REVIEW_BADGES.good;
    if (loss <= 200) return REVIEW_BADGES.inaccuracy;
    if (loss <= 500) return REVIEW_BADGES.mistake;
    return REVIEW_BADGES.blunder;
}

/**
 * Dynamic badge text stored in the analysis record (§17.11). The shared
 * `REVIEW_BADGES` objects are frozen, so «Мат в 3» never mutates them.
 */
function badgeLabelFor(badge, bestScore, playedScore) {
    const key = badge && badge.key ? badge.key : badge;
    if (key === 'mate' || key === 'mate-in') {
        const moves = mateMovesForLabel(playedScore);
        return moves ? `Мат в ${moves}` : 'Мат';
    }
    if (key === 'missed-mate') {
        const moves = mateMovesForLabel(bestScore);
        return moves ? `Упущен мат в ${moves}` : 'Упущен мат';
    }
    if (key === 'mated') {
        // The badge is also used when this very move allows the mate while
        // the best move was safe (§17.11.8): then `bestScore` carries no
        // distance and the played score must supply `N`.
        const score = mateDistance(playedScore) !== null && playedScore < 0
            ? playedScore
            : bestScore;
        const moves = mateMovesForLabel(score);
        return moves ? `Мат соперника в ${moves}` : 'Мат соперника';
    }
    return REVIEW_BADGES[key] ? REVIEW_BADGES[key].label : '';
}

/** `+1.24`, `−0.40`, `мат`, `мат в 3`, `−мат в 3`. */
function formatScore(cp) {
    if (!Number.isFinite(cp)) return '—';
    const distance = mateDistance(cp);
    if (distance !== null) {
        const base = cp > 0 ? 'мат' : '−мат';
        const moves = mateMovesForLabel(cp);
        return moves ? `${base} в ${moves}` : base;
    }
    const value = cp / 100;
    const sign = value > 0 ? '+' : (value < 0 ? '−' : '');
    return `${sign}${Math.abs(value).toFixed(2)}`;
}

/* ---------------------------------------------------------- evaluation bar */

/** Scale of the logistic evaluation bar (500 cp ≈ 73/27). */
const EVAL_BAR_SCALE = 500;

/** White share for a centipawn score: mate = 100/0, otherwise clamped 1..99. */
function evalPointsFromWhiteCp(cp, mateThreshold, scale = EVAL_BAR_SCALE) {
    if (!Number.isFinite(cp)) return null;
    if (Number.isFinite(mateThreshold) && Math.abs(cp) >= mateThreshold) {
        return cp > 0 ? 100 : 0;
    }
    const raw = 100 / (1 + Math.exp(-cp / scale));
    return Math.min(99, Math.max(1, Math.round(raw)));
}

/** Terminal position always shows the actual result, never a search score. */
function evalTerminalPoints(session) {
    const result = session && session.result;
    if (!result || !result.winner) return null;
    if (result.winner === 'draw') return 50;
    if (result.winner === 'white') return 100;
    if (result.winner === 'black') return 0;
    return null;
}

/**
 * Explicit evaluation of the position after each half-move, as White points.
 * Node 0 is always the synthetic 50/50 start. `null` means no trustworthy
 * evaluation yet (pending, missing or error record).
 */
function evalExplicitPoints(session, analysis, mateThreshold, scale = EVAL_BAR_SCALE) {
    const plies = session && Array.isArray(session.plies) ? session.plies : [];
    const n = plies.length;
    const points = new Array(n + 1).fill(null);
    points[0] = 50;
    if (n === 0) return points;
    const terminal = evalTerminalPoints(session);
    const getRecord = index => (analysis && typeof analysis.get === 'function')
        ? analysis.get(index)
        : null;
    for (let i = 0; i < n; i++) {
        const ply = plies[i];
        const node = i + 1;
        // The final node shows the actual result, even when the last record
        // is an error or carries a stale/surprising score.
        if (node === n && terminal !== null) {
            points[node] = terminal;
            continue;
        }
        const rec = getRecord(i);
        if (session.mode === 'ai' && ply.color !== session.humanColor) {
            // An AI move is evaluated by the human's search on the position
            // after it: the next human ply's bestScore is the value before
            // that human moves. No separate search is needed.
            const next = plies[i + 1];
            const nextRec = next ? getRecord(i + 1) : null;
            if (next && next.color === session.humanColor &&
                nextRec && !nextRec.error && Number.isFinite(nextRec.bestScore)) {
                const cp = next.color === 'white' ? nextRec.bestScore : -nextRec.bestScore;
                points[node] = evalPointsFromWhiteCp(cp, mateThreshold, scale);
            }
            continue;
        }
        if (rec && !rec.error && Number.isFinite(rec.playedScore)) {
            const cp = ply.color === 'white' ? rec.playedScore : -rec.playedScore;
            points[node] = evalPointsFromWhiteCp(cp, mateThreshold, scale);
        }
    }
    return points;
}

/**
 * Carry-forward display rating plus per-move mover-perspective delta.
 * A delta is defined only when both adjacent positions have explicit values.
 */
function evalSeries(session, analysis, mateThreshold, scale = EVAL_BAR_SCALE) {
    const plies = session && Array.isArray(session.plies) ? session.plies : [];
    const n = plies.length;
    const explicit = evalExplicitPoints(session, analysis, mateThreshold, scale);
    const white = new Array(n + 1).fill(50);
    let last = 50;
    for (let j = 0; j <= n; j++) {
        if (explicit[j] !== null) last = explicit[j];
        white[j] = last;
    }
    const deltas = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
        if (explicit[i] === null || explicit[i + 1] === null) continue;
        const change = explicit[i + 1] - explicit[i];
        if (change === 0) {
            deltas[i] = 0;
        } else {
            deltas[i] = plies[i].color === 'white' ? change : -change;
        }
    }
    return { explicit, white, deltas };
}

/** `(+5)`, `(−7)`, `(0)`, `(—)` text content (U+2212 for the minus sign). */
function formatEvalDelta(delta) {
    if (delta === null || delta === undefined || !Number.isFinite(delta)) return '—';
    if (delta === 0) return '0';
    return delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`;
}

/** Spoken wording of a move's evaluation delta for row aria-labels. */
function formatEvalDeltaAria(delta) {
    if (delta === null || delta === undefined || !Number.isFinite(delta)) {
        return 'изменение оценки не рассчитано';
    }
    if (delta === 0) return 'оценка не изменилась';
    return delta > 0
        ? `оценка игрока выросла на ${delta}`
        : `оценка игрока снизилась на ${Math.abs(delta)}`;
}

/** Spelling of `+`/`#` for screen readers («шах»/«мат», not «плюс»/«решётка»). */
function notationForAria(notation) {
    const text = String(notation == null ? '' : notation);
    if (text.endsWith('#')) return `${text.slice(0, -1)} мат`;
    if (text.endsWith('+')) return `${text.slice(0, -1)} шах`;
    return text;
}

/**
 * Applies the played move once to a clone and reports both the board outcome
 * (§17.11) and the resulting state. The state is reused by the situation
 * context so the move is never applied twice.
 */
function applyMoveOutcomeWithState(state, ply) {
    const outcome = {
        inCheckBefore: !!state &&
            (state.status === 'check' || state.status === 'checkmate'),
        givesCheck: false,
        givesMate: false,
        status: state ? state.status : null
    };
    if (!state || !ply || !ply.from || !ply.to) return { outcome, after: null };
    let after;
    try {
        after = state.cloneState();
        after.applyMoveCore(
            ply.from.r, ply.from.c,
            ply.to.r, ply.to.c,
            ply.promotionChoice || null,
            { trackRepetition: false }
        );
    } catch (error) {
        return { outcome, after: null };
    }
    outcome.givesCheck = after.status === 'check' || after.status === 'checkmate';
    outcome.givesMate = after.status === 'checkmate';
    outcome.status = after.status;
    return { outcome, after };
}

/**
 * Applies the played move once to a clone and reports the board outcome
 * (§17.11). One cheap `applyMoveCore`; no extra search is started.
 */
function describeMoveOutcome(state, ply) {
    return applyMoveOutcomeWithState(state, ply).outcome;
}

/**
 * Material values of the approved simulation heuristic. The king is
 * deliberately worth 0 here (unlike the search's PIECE_VALUES).
 */
const SITUATION_VALUES = Object.freeze({
    P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0
});

/**
 * Best immediate material gain for the side to move after the played move.
 * Mirrors collect.mjs → bestImmediateGain(): only legal captures with
 * gain > 0, victim value minus the cheapest legal recapture on the target
 * square. This is a short static exchange estimate, not an AI search.
 */
function bestImmediateGainForState(state) {
    if (!state || !state.board || typeof state.turn !== 'string') return null;
    const moves = GameRules.getAllLegalMoves(state.board, state.turn);
    let best = null;
    for (const move of moves) {
        if (!move.isCapture) continue;
        const victim = state.board.getPiece(move.to.r, move.to.c);
        if (!victim) continue;
        const victimValue = SITUATION_VALUES[victim.type] || 0;
        let recaptureValue = Infinity;
        try {
            const after = state.cloneState();
            const result = after.applyMoveCore(
                move.from.r, move.from.c,
                move.to.r, move.to.c,
                null,
                { trackRepetition: false }
            );
            if (result && Array.isArray(result.opponentMoves)) {
                for (const reply of result.opponentMoves) {
                    if (reply.to.r !== move.to.r || reply.to.c !== move.to.c ||
                        !reply.isCapture) continue;
                    const recapturer = after.board.getPiece(reply.from.r, reply.from.c);
                    if (recapturer) {
                        recaptureValue = Math.min(
                            recaptureValue,
                            SITUATION_VALUES[recapturer.type] || 0
                        );
                    }
                }
            }
        } catch (error) {
            /* ignore malformed reply positions */
        }
        const gain = victimValue -
            (Number.isFinite(recaptureValue) ? recaptureValue : 0);
        if (gain > 0 && (!best || gain > best.gain)) {
            best = { gain, victimType: victim.type };
        }
    }
    return best;
}

/**
 * True when the opponent has a legal move that mates immediately after the
 * played move. Mirrors collect.mjs → allowsMateIn1().
 */
function allowsMateInOne(stateAfter, opponentColor) {
    if (!stateAfter || stateAfter.status === 'checkmate' ||
        stateAfter.status === 'stalemate') return false;
    const moves = GameRules.getAllLegalMoves(stateAfter.board, opponentColor);
    const promoRank = opponentColor === 'white' ? 0 : 7;
    for (const move of moves) {
        try {
            const after = stateAfter.cloneState();
            const pawn = after.board.getPiece(move.from.r, move.from.c);
            let choice = null;
            if (pawn && pawn.type === 'P' && move.to.r === promoRank) {
                choice = {
                    type: 'Q',
                    suit: after.suitsReset ? null : (pawn.suit || null)
                };
            }
            after.applyMoveCore(
                move.from.r, move.from.c,
                move.to.r, move.to.c,
                choice,
                { trackRepetition: false }
            );
            if (after.status === 'checkmate' && after.winner === opponentColor) {
                return true;
            }
        } catch (error) {
            /* ignore malformed reply positions */
        }
    }
    return false;
}

/**
 * Compact, read-only context used to choose a typical review message.
 * `opponentImmediateGain` is only computed for bad moves and
 * `allowsMateIn1` only for a mated position that was not already lost by
 * force before the move, exactly as required by the message cascade.
 */
function buildSituationContext({
    before, afterPlayed, move, analysis, bestPromotion, playedPromotion, legalCount
}) {
    if (!before || !before.board || typeof before.board.getPiece !== 'function' ||
        !move) return null;
    const color = move.color || before.turn;
    const opponent = color === 'white' ? 'black' : 'white';
    const promoRank = color === 'white' ? 0 : 7;
    const best = analysis && analysis.best ? analysis.best : null;
    const bestPiece = best && best.from
        ? before.board.getPiece(best.from.r, best.from.c)
        : null;
    const bestTarget = best && best.to
        ? before.board.getPiece(best.to.r, best.to.c)
        : null;
    const playedPiece = move.from
        ? before.board.getPiece(move.from.r, move.from.c)
        : null;
    const playedTarget = move.to
        ? before.board.getPiece(move.to.r, move.to.c)
        : null;

    const bestIsPromotion = !!(bestPiece &&
        bestPiece.color === color && bestPiece.type === 'P' &&
        (bestPromotion ||
            (best && best.to && best.to.r === promoRank)));
    const playedIsPromotion = !!(playedPiece &&
        playedPiece.color === color && playedPiece.type === 'P' &&
        move.to && move.to.r === promoRank);
    const bestCapture = !!(bestTarget && bestTarget.color === opponent);
    const playedCapture = !!(playedTarget && playedTarget.color === opponent);

    const badge = analysis && analysis.badge;
    const bad = badge === 'inaccuracy' || badge === 'mistake' ||
        badge === 'blunder';
    const opponentImmediateGain = bad && afterPlayed
        ? bestImmediateGainForState(afterPlayed)
        : null;
    const bestScore = analysis && analysis.bestScore;
    const allowsMateIn1 = badge === 'mated' &&
        Number.isFinite(bestScore) && bestScore > -MATE_THRESHOLD &&
        afterPlayed
        ? allowsMateInOne(afterPlayed, opponent)
        : false;

    return {
        legalCount: Number.isFinite(legalCount) ? legalCount : null,
        bestIsPromotion,
        playedIsPromotion,
        bestCapture,
        playedCapture,
        opponentImmediateGain,
        allowsMateIn1
    };
}

/** Queen promotion when a pawn reaches its last rank (review uses Q only). */
function promotionForMove(board, move, color) {
    if (!board || typeof board.getPiece !== 'function' ||
        !move || !move.from || !move.to) return null;
    const piece = board.getPiece(move.from.r, move.from.c);
    const promoRank = color === 'white' ? 0 : 7;
    if (!piece || piece.type !== 'P' || move.to.r !== promoRank) return null;
    return { type: 'Q', suit: piece.suit || null };
}
function sameSquare(a, b) {
    return !!a && !!b && a.from && b.from &&
        a.from.r === b.from.r && a.from.c === b.from.c &&
        a.to.r === b.to.r && a.to.c === b.to.c;
}

/** Normalizes `{ type, suit }` / a type string to a promotion choice or null. */
function normalizePromotion(value) {
    if (!value) return null;
    if (typeof value === 'string') {
        return value ? { type: value, suit: null } : null;
    }
    if (!value.type) return null;
    return { type: value.type, suit: value.suit || null };
}

/** Promotions are equal only with the same piece type and (active) suit. */
function samePromotion(a, b) {
    const pa = normalizePromotion(a);
    const pb = normalizePromotion(b);
    if (!pa || !pb) return !pa && !pb;
    return pa.type === pb.type && (pa.suit || null) === (pb.suit || null);
}

/**
 * Exact move identity for review: the same from/to squares and the same
 * promotion choice (type + suit). Non-promotions compare as null.
 */
function sameReviewMove(a, b, aPromotion = undefined, bPromotion = undefined) {
    if (!sameSquare(a, b)) return false;
    const ap = aPromotion === undefined ? a.promotionChoice : aPromotion;
    const bp = bPromotion === undefined ? b.promotionChoice : bPromotion;
    return samePromotion(ap, bp);
}
function squareName(square) {
    if (!square) return '??';
    return `${FILES[square.c] || '?'}${8 - square.r}`;
}

/** Human promotion notation: `Q♠`, `N♣`, `Q` (suitless). */
function promotionLabel(promotion) {
    const promo = normalizePromotion(promotion);
    if (!promo) return '—';
    const suit = promo.suit && SUITS[promo.suit] ? SUITS[promo.suit].symbol : '';
    return `${promo.type}${suit}`;
}

/**
 * Card notation for a move: `Q♠d8-e7`, a pawn keeps only its suit symbol,
 * `x` marks a capture and a promotion is written as `=Q♠`. The shape matches
 * the engine's `formatNotation`, so the played and the best lines read the
 * same; the check/mate suffix is added by the caller.
 */
function moveLabel(board, move, promotionChoice = null) {
    if (!move || !move.from || !move.to) return '—';
    const readable = board && typeof board.getPiece === 'function';
    const piece = readable ? board.getPiece(move.from.r, move.from.c) : null;
    const type = piece && piece.type ? piece.type : 'P';
    const suit = piece && piece.suit && SUITS[piece.suit]
        ? SUITS[piece.suit].symbol
        : '';
    const captured = readable ? board.getPiece(move.to.r, move.to.c) : null;
    let label = `${type === 'P' ? '' : type}${suit}` +
        `${squareName(move.from)}${captured ? 'x' : '-'}${squareName(move.to)}`;
    if (promotionChoice && promotionChoice.type) {
        const promoType = promotionChoice.type === 'N' ? 'N' : promotionChoice.type;
        const promoSuit = promotionChoice.suit && SUITS[promotionChoice.suit]
            ? SUITS[promotionChoice.suit].symbol
            : suit;
        label += `=${promoType}${promoSuit}`;
    }
    return label;
}

function cloneConfig(config) {
    if (!config) return null;
    const copy = { ...config };
    if (Array.isArray(config.suits)) copy.suits = [...config.suits];
    if (Array.isArray(config.pieces)) copy.pieces = [...config.pieces];
    return copy;
}

/** Old snapshots/sessions without the field are treated as a visible bank. */
function isBankHiddenSession(session) {
    return session?.config?.hiddenBank === true;
}

function clonePieces(list) {
    return (list || []).map(piece => ({ ...piece }));
}

function cloneMove(move) {
    if (!move) return null;
    return {
        ...move,
        from: move.from ? { ...move.from } : null,
        to: move.to ? { ...move.to } : null,
        piece: move.piece ? { ...move.piece } : null,
        captured: move.captured ? { ...move.captured } : null,
        promotionChoice: move.promotionChoice ? { ...move.promotionChoice } : null,
        spawnEvents: (move.spawnEvents || []).map(event => ({ ...event }))
    };
}

/**
 * Compact, independent copy of one position. Keeping the fields the engine
 * needs (including delayed spawns, repetition history and the RNG) is required
 * for an analysis that matches the real game.
 */
function compactSnapshot(state, gameConfig) {
    if (!state) return null;
    return {
        board: state.board && typeof state.board.clone === 'function'
            ? state.board.clone()
            : state.board,
        deck: [...(state.deck || [])],
        whiteReserve: clonePieces(state.whiteReserve),
        blackReserve: clonePieces(state.blackReserve),
        capturedWhite: clonePieces(state.capturedWhite),
        capturedBlack: clonePieces(state.capturedBlack),
        delayedSpawns: (state.delayedSpawns || []).map(delayed => ({
            piece: { ...delayed.piece },
            player: delayed.player
        })),
        positionHistory: { ...(state.positionHistory || {}) },
        turn: state.turn,
        status: state.status,
        winner: state.winner || null,
        drawReason: state.drawReason || null,
        lastMove: cloneMove(state.lastMove),
        suitsResolved: !!state.suitsResolved,
        suitsReset: !!state.suitsReset,
        pendingSuitOffer: !!state.pendingSuitOffer,
        gameConfig: cloneConfig(gameConfig !== undefined ? gameConfig : state.gameConfig),
        rng: state.rng && typeof state.rng.clone === 'function'
            ? state.rng.clone()
            : (state.rng || null)
    };
}

/** Turn a snapshot back into a real `GameState` the AI can clone and search. */
function hydrateSnapshot(snapshot) {
    if (!snapshot) return null;
    const state = new GameState();
    state.board = snapshot.board && typeof snapshot.board.clone === 'function'
        ? snapshot.board.clone()
        : snapshot.board;
    state.deck = [...(snapshot.deck || [])];
    state.whiteReserve = clonePieces(snapshot.whiteReserve);
    state.blackReserve = clonePieces(snapshot.blackReserve);
    state.capturedWhite = clonePieces(snapshot.capturedWhite);
    state.capturedBlack = clonePieces(snapshot.capturedBlack);
    state.delayedSpawns = (snapshot.delayedSpawns || []).map(delayed => ({
        piece: { ...delayed.piece },
        player: delayed.player
    }));
    state.spawnEvents = [];
    state.positionHistory = { ...(snapshot.positionHistory || {}) };
    state.turn = snapshot.turn;
    state.status = snapshot.status;
    state.winner = snapshot.winner || null;
    state.drawReason = snapshot.drawReason || null;
    state.suitsResolved = !!snapshot.suitsResolved;
    state.suitsReset = !!snapshot.suitsReset;
    state.pendingSuitOffer = !!snapshot.pendingSuitOffer;
    state.gameConfig = cloneConfig(snapshot.gameConfig);
    state.rng = snapshot.rng && typeof snapshot.rng.clone === 'function'
        ? snapshot.rng.clone()
        : (snapshot.rng || null);
    state.lastMove = null;
    return state;
}

/**
 * Builds the review session from the finished engine.
 *
 * `states[i]` is the position **before** `plies[i]`; `states[0]` is the
 * starting position. Only the last `REVIEW_MAX_PLIES` half-moves are kept.
 */
function buildSession(engine, options = {}) {
    const history = engine.moveHistory || [];
    const snapshots = engine.snapshots || [];
    const offset = Math.max(0, history.length - REVIEW_MAX_PLIES);
    const kept = history.slice(offset);
    const config = engine.gameConfig || null;

    const states = [];
    for (let i = 0; i < kept.length; i++) {
        const snapshot = snapshots[offset + i];
        states.push(snapshot ? compactSnapshot(snapshot, config) : null);
    }

    const plies = kept.map((move, index) => {
        const before = states[index];
        const sourcePiece = before && before.board && move.from
            ? before.board.getPiece(move.from.r, move.from.c)
            : null;
        const piece = sourcePiece || move.piece || null;
        return {
            index: offset + index + 1,
            color: piece ? piece.color : (index % 2 === 0 ? 'white' : 'black'),
            notation: move.notation,
            from: move.from ? { ...move.from } : null,
            to: move.to ? { ...move.to } : null,
            piece: piece
                ? { type: piece.type, color: piece.color, suit: piece.suit || null }
                : { type: '?', color: null, suit: null },
            captured: move.captured ? { ...move.captured } : null,
            promotionChoice: move.promotionChoice ? { ...move.promotionChoice } : null,
            spawnEvents: (move.spawnEvents || []).map(event => ({ ...event }))
        };
    });

    const finalState = compactSnapshot(engine, config);

    // Suit events are not part of moveHistory: they are detected from the
    // `suitsReset` / `drawReason` transitions between consecutive snapshots.
    const events = [];
    const statesWithFinal = [...states, finalState];
    for (let i = 0; i < kept.length; i++) {
        const before = statesWithFinal[i];
        const after = statesWithFinal[i + 1];
        if (before && after && !before.suitsReset && after.suitsReset) {
            events.push({
                afterIndex: i,
                kind: 'suitReset',
                text: 'Отказ от ничьей по мастям — масти сброшены'
            });
        }
    }
    if (finalState && finalState.drawReason === 'suits_agreement') {
        events.push({
            afterIndex: Math.max(0, kept.length - 1),
            kind: 'suitDrawAccepted',
            text: 'Принята ничья по мастям — партия окончена'
        });
    }

    const mode = options.mode === 'ai' ? 'ai' : 'hotseat';
    const humanColor = mode === 'ai'
        ? (options.humanColor === 'black' ? 'black' : 'white')
        : null;

    // Two independent caches: «честная» оценка (колода не подглядывает) и
    // ретроспектива (учитывается реальный порядок колоды). `analysis` —
    // указатель на активный режим; переключение не уничтожает второй кэш,
    // поэтому отмена пересчёта возвращает готовый прежний разбор.
    const analysisModes = {
        honest: new Map(),
        retro: new Map()
    };

    return {
        version: 1,
        createdAt: Date.now(),
        mode,
        humanColor,
        result: {
            winner: engine.winner || null,
            reason: engine.drawReason || engine.status || null,
            plies: history.length
        },
        config: cloneConfig(config),
        plies,
        states,
        finalState,
        events,
        totalPlies: history.length,
        truncated: offset,
        retrospective: false,
        analysisModes,
        analysis: analysisModes.honest
    };
}

/** One-line result for the dock header. */
function describeResult(session) {
    if (!session) return '';
    const { winner, reason } = session.result;
    if (winner === 'draw') {
        if (reason === 'suits_agreement') return 'Ничья по мастям';
        if (reason === 'stalemate') return 'Ничья: пат';
        if (reason === 'repetition' || reason === 'agreement') return 'Ничья: повторение позиции';
        return 'Ничья';
    }
    if (!winner) return 'Партия завершена';
    const side = winner === 'white' ? 'Белые' : 'Чёрные';
    return reason === 'checkmate' ? `Мат: ${side}` : `Победа: ${side}`;
}

/**
 * The board position **after** half-move `index` (§17.12). `states[index]` is
 * the position before the move, so the next recorded snapshot is the answer;
 * the last move falls back to `finalState`. A missing snapshot is rebuilt with
 * one cheap `applyMoveCore` instead of leaving a hole in the timeline.
 */
function stateAfterPly(session, index) {
    if (!session || !Array.isArray(session.plies) || !session.plies[index]) return null;
    const next = session.states ? session.states[index + 1] : null;
    if (next) return next;
    if (index >= session.plies.length - 1) return session.finalState;
    const before = session.states ? session.states[index] : null;
    if (!before) return session.finalState;
    const ply = session.plies[index];
    if (!ply.from || !ply.to) return session.finalState;
    try {
        const state = hydrateSnapshot(before);
        state.applyMoveCore(
            ply.from.r, ply.from.c,
            ply.to.r, ply.to.c,
            ply.promotionChoice || null,
            { trackRepetition: false }
        );
        return compactSnapshot(state, session.config);
    } catch (error) {
        return session.finalState;
    }
}

/**
 * Chronological timeline: the start position, moves interleaved with suit
 * events, then the final position (§17.12).
 */
function buildEntries(session) {
    if (!session) return [];
    const entries = [{ type: 'start' }];
    for (let i = 0; i < session.plies.length; i++) {
        entries.push({ type: 'move', ply: i });
        for (const event of session.events) {
            if (event.afterIndex === i) entries.push({ type: 'event', event });
        }
    }
    // The move entry renders the position *after* the move; the final record
    // keeps the result reachable even when the last half-move is an event.
    entries.push({ type: 'final' });
    return entries;
}

function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

/* ==========================================================================
   Controller
   ========================================================================== */
class ReviewController {
    constructor(app) {
        this.app = app;
        this.session = null;
        this.entries = [];
        this.current = 0;
        this.running = false;
        this.cancelled = false;
        // Per-pass state (M18/F4). Each analysis pass owns a `run`; a delayed
        // result can only write to the session it captured and `dispose()`
        // cancels the run itself instead of reviving it through `cancelled`.
        this.activeRun = null;
        this.reopenVictory = false;
        this.openSource = 'victory';
        this.closed = false;
        this.startPly = null;
        this.recentDurations = [];
        // Режим, из которого переключились: отмена пересчёта возвращает его
        // вместе с готовым кэшем (spec §17.10.4).
        this.modeSwitchFrom = null;
        // Evaluation-bar observers and contrast animation state.
        this.evalObserver = null;
        this.evalResizeHandler = null;
        this.evalObserved = false;
        this.evalRafId = null;
        this.evalToneGeneration = 0;
        this.evalFontToken = null;

        this.doc = app && app.dom && app.dom.board
            ? app.dom.board.ownerDocument
            : (typeof document !== 'undefined' ? document : null);
        this.refs = this.collectRefs();
        this.bind();
        this.observeEvalBar();
    }

    collectRefs() {
        const get = id => (this.doc ? this.doc.getElementById(id) : null);
        const arrowSvg = get('reviewArrowSvg');
        return {
            progressModal: get('reviewProgressModal'),
            progressText: get('reviewProgressText'),
            progressBar: get('reviewProgressBar'),
            etaText: get('reviewEta'),
            cancelBtn: get('reviewCancelBtn'),
            dock: get('reviewDock'),
            result: get('reviewResult'),
            eval: get('reviewEval'),
            evalTrack: get('reviewEvalTrack'),
            evalWhite: get('reviewEvalWhite'),
            evalWhiteScore: get('reviewEvalWhiteScore'),
            evalBlackScore: get('reviewEvalBlackScore'),
            timeline: get('reviewTimeline'),
            counter: get('reviewCounter'),
            currentCard: get('reviewCurrent'),
            exitBtn: get('reviewExitBtn'),
            firstBtn: get('reviewFirstBtn'),
            prevBtn: get('reviewPrevBtn'),
            nextBtn: get('reviewNextBtn'),
            lastBtn: get('reviewLastBtn'),
            resumeBtn: get('reviewResumeBtn'),
            retroDock: get('reviewRetroToggle'),
            arrowSvg,
            arrowPlayedLine: get('reviewArrowPlayedLine'),
            arrowBestLine: get('reviewArrowBestLine'),
            appContainer: this.doc ? this.doc.querySelector('.app-container') : null
        };
    }

    bind() {
        const refs = this.refs;
        if (refs.cancelBtn) {
            refs.cancelBtn.addEventListener('click', () => this.cancel());
        }
        if (refs.exitBtn) {
            refs.exitBtn.addEventListener('click', () => this.close());
        }
        if (refs.firstBtn) {
            refs.firstBtn.addEventListener('click', () => this.goToEntry(0));
        }
        if (refs.prevBtn) {
            refs.prevBtn.addEventListener('click', () => this.goToEntry(this.current - 1));
        }
        if (refs.nextBtn) {
            refs.nextBtn.addEventListener('click', () => this.goToEntry(this.current + 1));
        }
        if (refs.lastBtn) {
            refs.lastBtn.addEventListener('click', () => this.goToEntry(this.entries.length - 1));
        }
        if (refs.resumeBtn) {
            refs.resumeBtn.addEventListener('click', () => this.open(this.currentPlyNumber()));
        }
        if (refs.retroDock) {
            refs.retroDock.addEventListener('change', () => this.setRetrospective(refs.retroDock.checked));
        }
        if (refs.timeline) {
            refs.timeline.addEventListener('click', (event) => {
                const row = event.target && event.target.closest
                    ? event.target.closest('[data-entry]')
                    : null;
                if (!row) return;
                this.goToEntry(Number(row.dataset.entry));
            });
        }
        if (refs.currentCard) {
            refs.currentCard.addEventListener('click', (event) => {
                const action = event.target && event.target.closest
                    ? event.target.closest('[data-action="retry"]')
                    : null;
                if (action) this.retryCurrent();
            });
        }
        if (this.doc) {
            this.doc.addEventListener('keydown', (event) => this.onKeyDown(event));
        }
    }

    onKeyDown(event) {
        if (!this.app || !this.app.reviewMode) {
            // The progress modal can be the only visible surface (first pass
            // after a game). Keep its own focus trap alive even then.
            this.handleModalKeys(event);
            return;
        }
        // A progress modal can be open on top of the dock during a
        // recalculation or a retry: do not navigate or trap focus behind it.
        if (this.refs.progressModal && this.refs.progressModal.classList.contains('open')) {
            this.handleModalKeys(event, true);
            return;
        }
        const target = event.target;
        if (target && target.closest && target.closest('input, textarea, select, [contenteditable="true"]')) {
            return;
        }
        switch (event.key) {
            case 'ArrowLeft':
                event.preventDefault();
                this.goToEntry(this.current - 1);
                break;
            case 'ArrowRight':
                event.preventDefault();
                this.goToEntry(this.current + 1);
                break;
            case 'Home':
                event.preventDefault();
                this.goToEntry(0);
                break;
            case 'End':
                event.preventDefault();
                this.goToEntry(this.entries.length - 1);
                break;
            case 'Tab':
                this.trapTab(event);
                break;
            case 'Escape':
                event.preventDefault();
                this.close();
                break;
            default:
                break;
        }
    }

    /** Focus trap and Escape for the progress dialog (spec §4.1, WCAG 2.4.3). */
    handleModalKeys(event, alsoReview = false) {
        const modal = this.refs.progressModal;
        if (!modal || !modal.classList.contains('open')) return;
        if (event.key === 'Tab') {
            this.trapFocus(modal, event);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            this.cancel();
        } else if (alsoReview) {
            // Swallow review navigation while the dialog is on top.
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                event.preventDefault();
            }
        }
    }

    /** Keeps keyboard focus inside the review dock (spec §4.5). */
    trapTab(event) {
        this.trapFocus(this.refs.dock, event);
    }

    /** Generic Tab/Shift+Tab trap for a container. */
    trapFocus(container, event) {
        if (!container) return;
        const items = [...container.querySelectorAll(
            'button, input, [href], [tabindex]:not([tabindex="-1"])'
        )].filter(el => !el.disabled && el.offsetParent !== null);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = this.doc ? this.doc.activeElement : null;
        const inside = active && container.contains(active);
        if (event.shiftKey) {
            if (!inside || active === first) {
                event.preventDefault();
                last.focus();
            }
        } else if (!inside || active === last) {
            event.preventDefault();
            first.focus();
        }
    }

    /* ---------------------------------------------------------------- mode */

    modeInfo() {
        const app = this.app;
        if (app.gameMode === 'custom') {
            if (app.isCustomAiGame()) {
                return { mode: 'ai', humanColor: app.customAiSide === 'black' ? 'black' : 'white' };
            }
            return { mode: 'hotseat', humanColor: null };
        }
        if (app.gameMode === 'ai-white') return { mode: 'ai', humanColor: 'white' };
        if (app.gameMode === 'ai-black') return { mode: 'ai', humanColor: 'black' };
        return { mode: 'hotseat', humanColor: null };
    }

    canOpen() {
        const app = this.app;
        return !!app && !!app.engine && app.gameMode !== 'tutorial' && app.engine.isGameOver();
    }

    hasAnalysablePlies() {
        const history = (this.app && this.app.engine && this.app.engine.moveHistory) || [];
        if (history.length === 0) return false;
        const info = this.modeInfo();
        if (info.mode === 'hotseat') return true;
        return history.some(move => move.piece && move.piece.color === info.humanColor);
    }

    queueIndices() {
        if (!this.session) return [];
        const queue = [];
        for (let i = 0; i < this.session.plies.length; i++) {
            const ply = this.session.plies[i];
            if (this.session.mode === 'hotseat' || ply.color === this.session.humanColor) {
                queue.push(i);
            }
        }
        return queue;
    }

    countDone(queue, session = this.session) {
        if (!session) return 0;
        return queue.filter(index => session.analysis.has(index)).length;
    }

    /* -------------------------------------------------------------- public */

    open(startPly = null, source = null) {
        if (!this.canOpen()) return false;
        // The review replaces the victory screen; never leave it stacked.
        const victory = this.app && this.app.dom ? this.app.dom.victoryModal : null;
        if (victory && typeof this.app.closeModal === 'function') {
            this.app.closeModal(victory, { returnFocus: false });
        }
        this.startPly = (startPly === null || startPly === undefined)
            ? null
            : Number(startPly);
        if (source === 'history' || source === 'victory' || source === 'dock') {
            this.openSource = source;
        } else {
            this.openSource = this.app.reviewMode ? 'dock' : 'victory';
        }
        this.closed = false;
        this.observeEvalBar();

        if (!this.session) {
            this.session = buildSession(this.app.engine, this.modeInfo());
            this.switchMode(false);
            this.recentDurations = [];
        }
        this.cancelled = false;
        this.reopenVictory = false;
        this.entries = buildEntries(this.session);
        this.syncRetroToggles();

        const queue = this.queueIndices();
        const pending = queue.filter(index => !this.session.analysis.has(index));
        if (pending.length === 0) {
            // Nothing to run: a pending "switch" can no longer be cancelled.
            this.modeSwitchFrom = null;
            this.showReview(this.startPly);
            this.startPly = null;
            return true;
        }
        this.showProgress(queue);
        this.analyzeQueue(queue);
        return true;
    }

    close() {
        this.cancelled = this.running;
        this.closed = true;
        if (this.app.reviewMode) this.exitMode();
        this.hideArrows();
    }

    dispose() {
        this.cancelled = true;
        // Cancel the pass itself (M18/F4). Resetting only the global flag
        // would let a later `open()` revive the old pass in a new session.
        if (this.activeRun) {
            this.activeRun.cancelled = true;
            this.activeRun = null;
        }
        this.running = false;
        this.reopenVictory = false;
        this.closed = true;
        this.session = null;
        this.entries = [];
        this.current = 0;
        this.recentDurations = [];
        this.modeSwitchFrom = null;
        this.hideProgress();
        this.hideArrows();
        this.disposeEvalBar();
        this.syncRetroToggles(false);
        this.app.reviewMode = false;
        if (this.refs.appContainer) this.refs.appContainer.classList.remove('review-mode');
        if (this.refs.dock) this.refs.dock.hidden = true;
    }

    goTo(plyNumber) {
        if (!this.session) return;
        this.entries = buildEntries(this.session);
        const index = this.entryIndexForPly(plyNumber);
        if (index >= 0) this.goToEntry(index);
    }

    /** Index of the record for a half-move number; `0` is the start record. */
    entryIndexForPly(plyNumber) {
        const value = Number(plyNumber);
        if (value === 0) {
            return this.entries.findIndex(entry => entry.type === 'start');
        }
        return this.entries.findIndex(entry =>
            entry.type === 'move' &&
            this.session.plies[entry.ply].index === value);
    }

    goToEntry(index) {
        if (!this.entries.length) return;
        const next = Math.max(0, Math.min(this.entries.length - 1, index));
        this.current = next;
        this.renderCurrent();
    }

    getCurrent() {
        if (!this.session || !this.entries.length) {
            return { state: null, before: null, move: null, analysis: null, event: null };
        }
        const entry = this.entries[this.current];
        if (!entry) return { state: null, before: null, move: null, analysis: null, event: null };
        if (entry.type === 'start') {
            return {
                state: this.session.states[0] || this.session.finalState,
                before: null,
                move: null,
                analysis: null,
                event: null,
                start: true
            };
        }
        if (entry.type === 'final') {
            return {
                state: this.session.finalState,
                before: null,
                move: null,
                analysis: null,
                event: null,
                final: true
            };
        }
        if (entry.type === 'event') {
            const state = stateAfterPly(this.session, entry.event.afterIndex) ||
                this.session.finalState;
            return { state, before: null, move: null, analysis: null, event: entry.event };
        }
        const move = this.session.plies[entry.ply];
        return {
            state: stateAfterPly(this.session, entry.ply),
            before: this.session.states[entry.ply] || null,
            move,
            analysis: this.session.analysis.get(entry.ply) || null,
            event: null
        };
    }

    setRetrospective(flag) {
        const value = !!flag;
        // Checking this before touching the checkbox: during a running pass
        // the mode must not change, so the checkbox has to be reset to the
        // actual state instead of showing the rejected choice.
        if (!this.session || this.running) {
            this.syncRetroToggles();
            return;
        }
        if (!!this.session.retrospective === value) {
            this.syncRetroToggles(value);
            return;
        }
        this.modeSwitchFrom = !!this.session.retrospective;
        this.switchMode(value);
        this.recentDurations = [];
        const ply = this.currentPlyNumber();
        if (this.app.reviewMode) {
            this.open(ply);
        } else if (this.refs.dock) {
            this.refs.dock.hidden = true;
        }
    }

    /**
     * Switches the active analysis cache. Both directions are kept, so
     * returning to a mode that was already computed is instant and cancel
     * never destroys finished results (spec §17.10.4).
     */
    switchMode(retro) {
        if (!this.session || !this.session.analysisModes) return;
        const value = !!retro;
        this.session.retrospective = value;
        this.session.analysis = value
            ? this.session.analysisModes.retro
            : this.session.analysisModes.honest;
    }

    /**
     * Cancel tail for a mode switch: restores the previous mode and its
     * cache, then syncs the checkbox. Returns true when a switch happened.
     */
    revertModeSwitch() {
        if (this.modeSwitchFrom === null) return false;
        const previous = this.modeSwitchFrom;
        this.modeSwitchFrom = null;
        this.switchMode(previous);
        this.syncRetroToggles();
        return true;
    }

    cancel() {
        this.cancelled = true;
        // Cancelling the very first pass returns to the victory screen, where
        // the review button continues from the session cache. Entering from
        // the history table or recalculating from the dock stays in review
        // mode (partial badges + «Продолжить анализ»).
        this.reopenVictory = !this.app.reviewMode && this.openSource !== 'history';
        this.startPly = null;
        if (!this.running) {
            this.hideProgress();
            if (this.reopenVictory) this.returnToVictory();
            else this.showPartialReview();
        }
    }

    returnToVictory() {
        this.reopenVictory = false;
        const modal = this.app && this.app.dom ? this.app.dom.victoryModal : null;
        if (!modal) return;
        if (typeof this.app.openModal === 'function') {
            this.app.openModal(modal);
        } else {
            modal.classList.add('open');
        }
    }

    /**
     * Shows the review with whatever analysis is ready. Used when a
     * recalculation (or a first pass entered from the history table) is
     * cancelled: the player stays in review and can resume.
     */
    showPartialReview() {
        if (!this.session) return;
        this.entries = buildEntries(this.session);
        if (!this.entries.length) return;
        this.enterMode();
        this.renderTimeline();
        this.current = Math.max(0, Math.min(this.entries.length - 1, this.current));
        this.renderCurrent();
        const row = this.refs.timeline
            ? this.refs.timeline.querySelector('.review-row.current')
            : null;
        if (row && typeof row.focus === 'function') row.focus({ preventScroll: true });
    }

    /* ------------------------------------------------------------ analysis */

    async analyzeQueue(queue) {
        if (this.running || !this.session) return;
        const run = { session: this.session, cancelled: false };
        this.activeRun = run;
        this.running = true;
        const session = run.session;
        const total = queue.length;
        let durations = this.recentDurations.slice();
        this.updateProgress(this.countDone(queue, session), total, estimateEta(durations, this.countDone(queue, session), total));

        for (const index of queue) {
            if (this.cancelled || run.cancelled || this.session !== session) break;
            if (session.analysis.has(index)) continue;
            const started = Date.now();
            let record = null;
            try {
                record = await this.analyzePly(index, run);
            } catch (error) {
                record = { error: true, message: String((error && error.message) || error) };
            }
            if (this.cancelled || run.cancelled || this.session !== session) break;
            if (record) session.analysis.set(index, record);
            durations.push(Math.max(1, Date.now() - started));
            this.recentDurations = durations.slice(-5);
            const done = this.countDone(queue, session);
            this.updateProgress(done, total, estimateEta(durations, done, total));
            if (this.app.reviewMode) this.renderTimeline();
            await new Promise(resolve => setTimeout(resolve, 0));
        }

        const ownsRun = this.activeRun === run;
        if (ownsRun) this.activeRun = null;
        if (this.session !== session) return;
        if (ownsRun) this.running = false;
        this.hideProgress();
        if (run.cancelled) return;
        if (this.cancelled) {
            this.cancelled = false;
            this.startPly = null;
            // A cancelled mode switch returns to the previous mode *with*
            // its finished cache, so the dock shows the complete earlier
            // analysis instead of partial results of the new mode.
            this.revertModeSwitch();
            if (this.reopenVictory) {
                this.returnToVictory();
            } else if (!this.closed && (this.app.reviewMode || this.openSource === 'history')) {
                // Cancelled recalculation or history entry: show the partial
                // state and offer «Продолжить анализ» instead of stale badges.
                this.showPartialReview();
            }
            return;
        }
        this.modeSwitchFrom = null;
        const ply = this.startPly;
        this.startPly = null;
        this.showReview(ply);
    }

    async analyzePly(index, run = null) {
        const session = run ? run.session : this.session;
        if (!session) return null;
        const ply = session.plies[index];
        const snapshot = session.states[index];
        if (!ply || !snapshot) {
            return { error: true, message: 'Нет снимка позиции' };
        }

        const state = hydrateSnapshot(snapshot);
        const profile = REVIEW_PROFILE;
        const fairBank = !session.retrospective;
        const bankVisible = !isBankHiddenSession(session);
        const shouldStop = () => this.cancelled || !!(run && run.cancelled);
        const ai = new ChessDurakAI(state);

        // 1. Best move: the ordinary fast alpha-beta search on the shared
        // hard profile (same depth/budget, position-derived seed and root
        // promotion/check extensions as gameplay), without collectScores.
        const bestResult = await ai.findBestMove(ply.color, 'hard', {
            state,
            maxDepth: profile.maxDepth,
            softMs: profile.softMs,
            hardMs: profile.hardMs,
            fairBank,
            bankVisible,
            withStats: true,
            shouldStop
        });
        if (this.cancelled || (run && run.cancelled)) return null;
        if (!bestResult || !bestResult.from || !bestResult.to ||
            !Number.isFinite(bestResult.score) ||
            !Number.isInteger(bestResult.depthCompleted) ||
            bestResult.depthCompleted < 1) {
            return { error: true, message: 'Поиск не завершил ни одной итерации' };
        }

        const bestDepth = bestResult.depthCompleted;
        const bestScore = bestResult.score;
        const bestMove = {
            from: { ...bestResult.from },
            to: { ...bestResult.to }
        };
        const bestPromotion = normalizePromotion(bestResult.promotionChoice) ||
            promotionForMove(state.board, bestMove, ply.color);
        const chosenPromotion = normalizePromotion(ply.promotionChoice);
        const basePlayedPromotion = promotionForMove(state.board, ply, ply.color);
        const playedPromotion = basePlayedPromotion
            ? (chosenPromotion || basePlayedPromotion)
            : null;
        const legalMoves = GameRules.getAllLegalMoves(state.board, ply.color);
        const legalPlayed = legalMoves.find(move => sameSquare(move, ply)) || null;

        let playedScore;
        let playedDepth = null;
        let fallback = false;
        if (legalPlayed) {
            // 2. Played move: a separate search forced onto that single root
            // move. It starts from the same root position and seed, so the
            // hidden deck scenario, profile and root extensions match the
            // best-move search and the two scores are directly comparable.
            const forced = await this.scorePlayedRoot(
                state, ply, playedPromotion, profile, bestDepth, run);
            if (this.cancelled || (run && run.cancelled)) return null;
            if (!forced || !Number.isFinite(forced.score)) {
                return { error: true, message: 'Не удалось посчитать сыгранный ход' };
            }
            playedScore = forced.score;
            playedDepth = forced.depth;
        } else {
            // A ply that is not a legal root move (malformed snapshot) is
            // scored by the short fallback search; it is never an exact best.
            fallback = true;
            playedScore = await this.scoreFallback(state, ply, run);
            if (this.cancelled || (run && run.cancelled)) return null;
            if (playedScore === null || !Number.isFinite(playedScore)) {
                return { error: true, message: 'Не удалось посчитать сыгранный ход' };
            }
        }

        const loss = Math.max(0, bestScore - playedScore);
        // Exact best means the played move was searched at the same completed
        // depth and loses nothing to the best search; ties with another move
        // count too. Full-move identity (squares + promotion type/suit) is
        // still kept for the card/arrows (`best`, `playedPromotion`).
        const exactBest = !fallback &&
            playedDepth === bestDepth &&
            loss <= REVIEW_BEST_EPSILON;
        const rank = exactBest ? 1 : 2;
        const badge = classifyReview(loss, bestScore, playedScore, exactBest);
        // The played move is applied once: its outcome and the after-move
        // state (reused by the situation context) come from the same copy.
        const playedApplication = applyMoveOutcomeWithState(state, ply);
        const outcome = playedApplication.outcome;
        const situationContext = buildSituationContext({
            before: state,
            afterPlayed: playedApplication.after,
            move: ply,
            analysis: {
                best: bestMove,
                bestScore,
                badge: badge.key
            },
            bestPromotion,
            playedPromotion,
            legalCount: legalMoves.length
        });
        // The card prints the best move with the same check/mate suffix the
        // engine writes into played notation (§17.12), so the alternative is
        // applied once here instead of on every render.
        const bestOutcome = describeMoveOutcome(state, {
            ...bestMove,
            promotionChoice: bestPromotion
        });

        return {
            best: bestMove,
            bestPromotion,
            bestScore,
            playedScore,
            playedPromotion: playedPromotion ? { ...playedPromotion } : null,
            loss,
            rank,
            exactBest,
            badge: badge.key,
            badgeLabel: badgeLabelFor(badge, bestScore, playedScore),
            inCheckBefore: outcome.inCheckBefore,
            givesCheck: outcome.givesCheck,
            givesMate: outcome.givesMate,
            bestGivesCheck: bestOutcome.givesCheck,
            bestGivesMate: bestOutcome.givesMate,
            depth: bestDepth,
            playedDepth,
            fallback,
            situationContext
        };
    }

    /**
     * Score the played move by forcing the ordinary hard search onto exactly
     * that root move at the depth completed by the best-move search. Using the
     * same root state (and therefore the same position-derived fair-bank seed)
     * keeps the hidden-deck scenario and root extensions identical, so the
     * returned score is from the mover's perspective and directly comparable
     * to `bestScore`. Retries once with extra time if that line could not
     * finish the requested depth (M13/D8); cancellation never retries.
     */
    async scorePlayedRoot(state, ply, promotionChoice, profile = REVIEW_PROFILE, depth = profile.maxDepth, run = null) {
        const session = run ? run.session : this.session;
        const maxDepth = Math.max(1, Math.trunc(depth || profile.maxDepth));
        const ai = new ChessDurakAI(state);
        const search = (softMs, hardMs) => ai.findBestMove(ply.color, 'hard', {
            state,
            maxDepth,
            softMs,
            hardMs,
            fairBank: !(session && session.retrospective),
            bankVisible: !isBankHiddenSession(session),
            rootMove: { from: { ...ply.from }, to: { ...ply.to } },
            rootPromotion: promotionChoice ? { ...promotionChoice } : null,
            withStats: true,
            shouldStop: () => this.cancelled || !!(run && run.cancelled)
        });
        const valid = result => !!result && !!result.from && !!result.to &&
            Number.isFinite(result.score) && result.aborted !== true &&
            result.depthCompleted === maxDepth;
        let result = await search(profile.softMs, profile.hardMs);
        if (!valid(result) && !this.cancelled && !(run && run.cancelled)) {
            result = await search(
                profile.softMs + PLAYED_RETRY_MS,
                profile.hardMs + PLAYED_RETRY_MS
            );
        }
        if (!valid(result)) return null;
        return { score: result.score, depth: result.depthCompleted };
    }

    /**
     * Score a played move by searching the position it leads to: apply it on
     * a clone, then run the opponent's search on `profile` and invert the
     * sign. `promotionChoice` defaults to the recorded choice; a promotion
     * ply passes the full type+suit explicitly (M13/R1). A missing, aborted
     * or non-finite reply returns `null` — never a fake 0 that would turn a
     * timeout into a verdict (M13/R2). The deep profile retries once with a
     * larger budget when the reply aborts (M13/D8).
     */
    async scorePlayedMove(state, ply, profile = REVIEW_PROFILE, promotionChoice = undefined, run = null) {
        const session = run ? run.session : this.session;
        const choice = promotionChoice === undefined
            ? (ply.promotionChoice || null)
            : promotionChoice;
        const after = state.cloneState();
        try {
            after.applyMoveCore(
                ply.from.r, ply.from.c,
                ply.to.r, ply.to.c,
                choice,
                { trackRepetition: true }
            );
        } catch (error) {
            return null;
        }
        if (after.status === 'checkmate') {
            return after.winner === ply.color ? MATE : -MATE;
        }
        if (after.status === 'stalemate' || after.status === 'repetition') return 0;
        const opponentAi = new ChessDurakAI(after);
        const searchReply = (softMs, hardMs) => opponentAi.findBestMove(after.turn, 'hard', {
            state: after,
            maxDepth: profile.maxDepth,
            softMs,
            hardMs,
            fairBank: !(session && session.retrospective),
            bankVisible: !isBankHiddenSession(session),
            withStats: true,
            shouldStop: () => this.cancelled || !!(run && run.cancelled)
        });
        let reply = await searchReply(profile.softMs, profile.hardMs);
        // M13/D8: a dense reply position may abort at the 3000 ms hard
        // deadline, leaving the whole ply as `error`. Retry once with more
        // time, only for the deep review profile and never after the user
        // cancelled. The cheap fallback keeps its single attempt.
        if (profile === REVIEW_PROFILE && reply &&
            reply.aborted === true && !this.cancelled &&
            !(run && run.cancelled)) {
            reply = await searchReply(
                profile.softMs + PLAYED_RETRY_MS,
                profile.hardMs + PLAYED_RETRY_MS
            );
        }
        if (!reply || reply.aborted === true || !Number.isFinite(reply.score)) {
            return null;
        }
        return -reply.score;
    }

    /**
     * Short reference for a move missing from the root list (malformed
     * analysis). Kept separate from the full-profile played reference so the
     * fast fallback stays cheap; both share the R2 null semantics.
     */
    async scoreFallback(state, ply, run = null) {
        return this.scorePlayedMove(
            state, ply, { maxDepth: 3, softMs: 500, hardMs: 900 }, undefined, run);
    }

    async retryCurrent() {
        if (this.running || !this.session || !this.entries.length) return;
        const entry = this.entries[this.current];
        if (!entry || entry.type !== 'move') return;
        const index = entry.ply;
        const run = { session: this.session, cancelled: false };
        this.activeRun = run;
        this.running = true;
        this.cancelled = false;
        this.showProgress([index]);
        this.updateProgress(0, 1, REVIEW_PROFILE.softMs);
        let record = null;
        try {
            record = await this.analyzePly(index, run);
        } catch (error) {
            record = { error: true, message: String((error && error.message) || error) };
        }
        // `dispose()` or a newer pass owns the controller now: leave their
        // state alone. The old record must never reach the new session.
        if (this.activeRun !== run || this.session !== run.session) return;
        if (record && !this.cancelled && !run.cancelled) {
            run.session.analysis.set(index, record);
            this.renderTimeline();
            this.renderCurrent();
        }
        this.activeRun = null;
        this.running = false;
        this.hideProgress();
    }

    /* ------------------------------------------------------------- progress */

    showProgress(queue) {
        if (!this.refs.progressModal) return;
        this.refs.progressModal.removeAttribute('inert');
        this.refs.progressModal.setAttribute('aria-hidden', 'false');
        this.refs.progressModal.classList.add('open');
        this.updateProgress(this.countDone(queue), queue.length,
            estimateEta(this.recentDurations, this.countDone(queue), queue.length));
        // A dialog must receive focus; «Отмена» is its only action.
        if (this.refs.cancelBtn) this.refs.cancelBtn.focus({ preventScroll: true });
    }

    hideProgress() {
        if (this.refs.progressModal) {
            this.refs.progressModal.classList.remove('open');
            this.refs.progressModal.setAttribute('aria-hidden', 'true');
            this.refs.progressModal.setAttribute('inert', '');
        }
        // Return focus out of the now-hidden dialog.
        const row = this.app && this.app.reviewMode && this.refs.timeline
            ? this.refs.timeline.querySelector('.review-row.current')
            : null;
        const fallback = this.app && this.app.dom ? this.app.dom.viewBoardBtn : null;
        const fallbackVisible = fallback && !fallback.hidden &&
            (typeof this.app.isElementVisible !== 'function' ||
                this.app.isElementVisible(fallback));
        const target = row || (fallbackVisible ? fallback : null);
        if (target && typeof target.focus === 'function') {
            target.focus({ preventScroll: true });
        }
    }

    updateProgress(done, total, eta) {
        const refs = this.refs;
        const percent = total > 0 ? Math.round((done / total) * 100) : 0;
        if (refs.progressText) {
            const label = this.session && this.session.mode === 'hotseat' ? 'Ходы' : 'Ходы игрока';
            refs.progressText.textContent = `${label}: ${done} / ${total} · ${percent}%`;
        }
        if (refs.progressBar) {
            refs.progressBar.style.width = `${percent}%`;
            refs.progressBar.setAttribute('aria-valuenow', String(percent));
        }
        if (refs.etaText) {
            refs.etaText.textContent = done >= total ? 'Готово' : formatEta(eta);
        }
    }

    syncRetroToggles(flag) {
        const value = flag === undefined
            ? !!(this.session && this.session.retrospective)
            : !!flag;
        if (this.refs.retroDock) this.refs.retroDock.checked = value;
    }

    /* ------------------------------------------------------------- eval bar */

    getEvalRaf() {
        const view = typeof window !== 'undefined' ? window : null;
        if (typeof requestAnimationFrame === 'function') return requestAnimationFrame;
        if (view && typeof view.requestAnimationFrame === 'function') {
            return view.requestAnimationFrame.bind(view);
        }
        return null;
    }

    getEvalCancelRaf() {
        const view = typeof window !== 'undefined' ? window : null;
        if (typeof cancelAnimationFrame === 'function') return cancelAnimationFrame;
        if (view && typeof view.cancelAnimationFrame === 'function') {
            return view.cancelAnimationFrame.bind(view);
        }
        return null;
    }

    prefersReducedMotion() {
        const view = typeof window !== 'undefined' ? window : null;
        const query = typeof matchMedia === 'function'
            ? matchMedia
            : (view && typeof view.matchMedia === 'function'
                ? view.matchMedia.bind(view)
                : null);
        if (!query) return false;
        try {
            return !!query('(prefers-reduced-motion: reduce)').matches;
        } catch (error) {
            return false;
        }
    }

    setEvalClass(element, name, enabled) {
        if (!element || !element.classList) return;
        if (typeof element.classList.toggle === 'function') {
            element.classList.toggle(name, enabled);
        } else if (enabled) {
            if (typeof element.classList.add === 'function') element.classList.add(name);
        } else if (typeof element.classList.remove === 'function') {
            element.classList.remove(name);
        }
    }

    /**
     * Contrast follows the *actual* fill and label rectangles, never a fixed
     * percentage threshold. A hidden dock (zero track width) leaves the
     * classes untouched until the bar has geometry again.
     */
    syncEvalTones() {
        const refs = this.refs;
        if (!refs.evalTrack || !refs.evalWhite ||
            !refs.evalWhiteScore || !refs.evalBlackScore) return;
        if (typeof refs.evalTrack.getBoundingClientRect !== 'function' ||
            typeof refs.evalWhite.getBoundingClientRect !== 'function' ||
            typeof refs.evalWhiteScore.getBoundingClientRect !== 'function' ||
            typeof refs.evalBlackScore.getBoundingClientRect !== 'function') return;
        const trackRect = refs.evalTrack.getBoundingClientRect();
        if (!trackRect || !(trackRect.width > 0)) return;
        const fillRect = refs.evalWhite.getBoundingClientRect();
        const whiteRect = refs.evalWhiteScore.getBoundingClientRect();
        const blackRect = refs.evalBlackScore.getBoundingClientRect();
        if (!fillRect || !whiteRect || !blackRect) return;
        const whiteOnDark = fillRect.right < whiteRect.left + whiteRect.width / 2;
        const blackOnLight = fillRect.right > blackRect.left + blackRect.width / 2;
        this.setEvalClass(refs.evalWhiteScore, 'is-on-dark', whiteOnDark);
        this.setEvalClass(refs.evalBlackScore, 'is-on-light', blackOnLight);
    }

    cancelEvalToneFrame() {
        if (this.evalRafId === null) return;
        const cancel = this.getEvalCancelRaf();
        if (cancel) {
            try {
                cancel(this.evalRafId);
            } catch (error) {
                // A stubbed/absent scheduler must never break rendering.
            }
        }
        this.evalRafId = null;
    }

    /**
     * Sync immediately, then follow the CSS width transition frame by frame
     * until the fill reaches its target width (or a generous safety deadline).
     */
    scheduleEvalTones() {
        this.syncEvalTones();
        this.cancelEvalToneFrame();
        const generation = ++this.evalToneGeneration;
        const refs = this.refs;
        if (!refs.evalTrack || !refs.evalWhite) return;
        if (typeof refs.evalTrack.getBoundingClientRect !== 'function' ||
            typeof refs.evalWhite.getBoundingClientRect !== 'function') return;
        const trackRect = refs.evalTrack.getBoundingClientRect();
        if (!trackRect || !(trackRect.width > 0)) return;
        if (this.prefersReducedMotion()) return;
        const raf = this.getEvalRaf();
        if (!raf) return;
        const started = Date.now();
        const step = () => {
            if (generation !== this.evalToneGeneration) return;
            this.evalRafId = null;
            this.syncEvalTones();
            const track = refs.evalTrack.getBoundingClientRect();
            const fill = refs.evalWhite.getBoundingClientRect();
            const pct = parseFloat(refs.evalWhite.style && refs.evalWhite.style.width);
            let finished = false;
            if (track && fill && track.width > 0 && Number.isFinite(pct)) {
                const clientWidth = Number.isFinite(refs.evalTrack.clientWidth)
                    ? refs.evalTrack.clientWidth
                    : track.width;
                const targetWidth = clientWidth * pct / 100;
                if (Math.abs(fill.width - targetWidth) <= 1) finished = true;
            }
            if (!finished && Date.now() - started >= 1500) finished = true;
            if (finished) return;
            this.evalRafId = raf(step);
        };
        this.evalRafId = raf(step);
    }

    observeEvalBar() {
        const refs = this.refs;
        if (!refs.evalTrack || this.evalObserved) return;
        this.evalObserved = true;
        const view = typeof window !== 'undefined' ? window : null;
        const ResizeObserverCtor = typeof ResizeObserver === 'function'
            ? ResizeObserver
            : (view && typeof view.ResizeObserver === 'function' ? view.ResizeObserver : null);
        if (ResizeObserverCtor) {
            try {
                this.evalObserver = new ResizeObserverCtor(() => this.syncEvalTones());
                this.evalObserver.observe(refs.evalTrack);
                if (refs.evalWhiteScore) this.evalObserver.observe(refs.evalWhiteScore);
                if (refs.evalBlackScore) this.evalObserver.observe(refs.evalBlackScore);
            } catch (error) {
                if (this.evalObserver && typeof this.evalObserver.disconnect === 'function') {
                    this.evalObserver.disconnect();
                }
                this.evalObserver = null;
            }
        }
        if (!this.evalObserver && view && typeof view.addEventListener === 'function') {
            this.evalResizeHandler = () => this.syncEvalTones();
            view.addEventListener('resize', this.evalResizeHandler);
        }
        const fonts = this.doc && this.doc.fonts;
        if (fonts && fonts.ready && typeof fonts.ready.then === 'function') {
            const token = {};
            this.evalFontToken = token;
            fonts.ready.then(() => {
                if (this.evalFontToken === token) this.syncEvalTones();
            });
        }
    }

    disposeEvalBar() {
        this.cancelEvalToneFrame();
        this.evalToneGeneration++;
        if (this.evalObserver) {
            if (typeof this.evalObserver.disconnect === 'function') {
                this.evalObserver.disconnect();
            }
            this.evalObserver = null;
        }
        if (this.evalResizeHandler) {
            const view = typeof window !== 'undefined' ? window : null;
            if (view && typeof view.removeEventListener === 'function') {
                view.removeEventListener('resize', this.evalResizeHandler);
            }
            this.evalResizeHandler = null;
        }
        this.evalObserved = false;
        this.evalFontToken = null;
    }

    /**
     * Update the 50/50 bar for the active record: start, move, event or final.
     * Many unit tests construct a controller without the new DOM refs, so the
     * method is a no-op until `#reviewEval` exists.
     */
    updateEvalBar(current) {
        const refs = this.refs;
        if (!this.session || !refs.eval) return;
        if (!Array.isArray(this.entries)) return;
        const entry = this.entries[this.current];
        if (!entry) return;
        const n = Array.isArray(this.session.plies) ? this.session.plies.length : 0;
        let node = 0;
        if (entry.type === 'move') {
            node = entry.ply + 1;
        } else if (entry.type === 'event') {
            node = entry.event.afterIndex + 1;
        } else if (entry.type === 'final') {
            node = n;
        }
        const series = evalSeries(
            this.session, this.session.analysis, MATE_THRESHOLD, EVAL_BAR_SCALE);
        const clamped = Math.max(0, Math.min(series.white.length - 1, node));
        const white = series.white[clamped];
        const black = 100 - white;
        if (refs.evalWhite && refs.evalWhite.style) {
            refs.evalWhite.style.width = `${white}%`;
        }
        if (refs.evalWhiteScore) refs.evalWhiteScore.textContent = String(white);
        if (refs.evalBlackScore) refs.evalBlackScore.textContent = String(black);
        if (typeof refs.eval.setAttribute === 'function') {
            refs.eval.setAttribute('aria-label',
                `Оценка позиции: белые ${white}, чёрные ${black} из 100`);
        }
        this.scheduleEvalTones();
    }

    /* ----------------------------------------------------------- rendering */

    showReview(startPly) {
        if (!this.session) return;
        this.entries = buildEntries(this.session);
        if (!this.entries.length) return;
        this.enterMode();
        this.renderTimeline();

        let target = this.entries.length - 1;
        if (startPly !== null && startPly !== undefined) {
            const found = this.entryIndexForPly(startPly);
            if (found >= 0) target = found;
        }
        this.current = Math.max(0, Math.min(this.entries.length - 1, target));
        this.renderCurrent();

        // Move keyboard focus into the dock without scrolling the page: on
        // stacked layouts the dock is below the board and focusing normally
        // would push the board out of the viewport.
        const currentRow = this.refs.timeline
            ? this.refs.timeline.querySelector('.review-row.current')
            : null;
        if (currentRow && typeof currentRow.focus === 'function') {
            currentRow.focus({ preventScroll: true });
        }
    }

    enterMode() {
        this.app.reviewMode = true;
        if (this.refs.appContainer) this.refs.appContainer.classList.add('review-mode');
        if (this.refs.dock) this.refs.dock.hidden = false;
        this.syncRetroToggles();
    }

    exitMode() {
        this.app.reviewMode = false;
        if (this.refs.appContainer) this.refs.appContainer.classList.remove('review-mode');
        if (this.refs.dock) this.refs.dock.hidden = true;
        this.hideArrows();
        this.app.renderAll();
    }

    renderCurrent() {
        const current = this.getCurrent();
        if (!this.session || !current.state) return;
        const view = this.viewOf(current);
        this.app.renderBoard(view);
        this.app.renderPlayerPanels(view);
        this.app.renderDeck(view);
        this.updateTimelineHighlight();
        this.updateCounter();
        this.updateEvalBar(current);
        this.updateCard(current);
        this.updateArrows(current);
    }

    badgeFor(index) {
        const record = this.session ? this.session.analysis.get(index) : null;
        if (record) {
            return record.error
                ? REVIEW_BADGES.error
                : (REVIEW_BADGES[record.badge] || REVIEW_BADGES.pending);
        }
        const queue = this.queueIndices();
        return queue.includes(index) ? REVIEW_BADGES.pending : null;
    }

    /** Dynamic badge text of a ply («Мат в 3», «Мат соперника»…) (§17.11). */
    badgeLabelFor(index) {
        const record = this.session ? this.session.analysis.get(index) : null;
        if (!record) {
            const badge = this.badgeFor(index);
            return badge ? badge.label : '';
        }
        if (record.error) return REVIEW_BADGES.error.label;
        if (record.badgeLabel) return record.badgeLabel;
        const badge = REVIEW_BADGES[record.badge] || REVIEW_BADGES.pending;
        return badge.label;
    }

    /** Compact side marker and wording for a ply colour (§17.15). */
    sideInfo(color) {
        const white = color !== 'black';
        return {
            key: white ? 'white' : 'black',
            marker: white ? 'Б' : 'Ч',
            word: white ? 'белые' : 'чёрные',
            genitive: white ? 'белых' : 'чёрных'
        };
    }

    /**
     * Promotion actually chosen by the played move: the recorded choice, the
     * analysed reference, or the legacy queen promotion inferred on the board.
     */
    playedPromotionFor(current) {
        const move = current && current.move;
        if (!move) return null;
        const chosen = normalizePromotion(move.promotionChoice);
        if (chosen) return chosen;
        const analysis = current.analysis;
        if (analysis && analysis.playedPromotion) {
            const recorded = normalizePromotion(analysis.playedPromotion);
            if (recorded) return recorded;
        }
        const sourceBoard = (current.before && current.before.board) ||
            (current.state && current.state.board);
        return promotionForMove(sourceBoard, move, move.color);
    }

    /** Best-move promotion from the analysis record, or the legacy queen fallback. */
    bestPromotionFor(current, analysis) {
        if (!analysis) return null;
        if (analysis.bestPromotion) {
            return normalizePromotion(analysis.bestPromotion);
        }
        const sourceBoard = (current && current.before && current.before.board) ||
            (current && current.state && current.state.board);
        return promotionForMove(
            sourceBoard, analysis.best, current && current.move && current.move.color);
    }

    /**
     * Read-only fallback for legacy cached records that have no stored
     * `situationContext`. Rebuilds the same compact context from the before
     * snapshot, the played move and the analysed best move. Never mutates the
     * record or the snapshot; returns `null` when reconstruction fails.
     */
    buildSituationContext(current, analysis, bestPromotion, playedPromotion) {
        try {
            if (!current || !current.before || !current.move ||
                !analysis || analysis.error) return null;
            const move = current.move;
            if (!move.from || !move.to) return null;
            const before = hydrateSnapshot(current.before);
            if (!before || !before.board ||
                typeof before.board.getPiece !== 'function') return null;
            const afterPlayed = before.cloneState();
            afterPlayed.applyMoveCore(
                move.from.r, move.from.c,
                move.to.r, move.to.c,
                playedPromotion || move.promotionChoice || null,
                { trackRepetition: false }
            );
            const legalMoves = GameRules.getAllLegalMoves(
                before.board, move.color || before.turn);
            return buildSituationContext({
                before,
                afterPlayed,
                move,
                analysis,
                bestPromotion,
                playedPromotion,
                legalCount: legalMoves.length
            });
        } catch (error) {
            return null;
        }
    }

    /**
     * Typical explanation for a finished analysis record. Uses the stored
     * context when present, otherwise the read-only legacy fallback. The
     * returned text is not escaped yet.
     */
    reviewMessageFor(current, analysis, bestPromotion = null, playedPromotion = null) {
        if (!analysis || analysis.error) return null;
        let context = analysis.situationContext;
        if (!context || typeof context !== 'object') {
            context = this.buildSituationContext(
                current, analysis, bestPromotion, playedPromotion);
        }
        try {
            return reviewMessageFor(analysis, context);
        } catch (error) {
            return null;
        }
    }

    /**
     * Exact best move: either the flag stored by analyzePly() or, for legacy
     * cached records, the same rule — identical squares + promotion type/suit
     * and a loss within epsilon.
     */
    isExactBestRecord(current, bestPromotion, playedPromotion) {
        const analysis = current && current.analysis;
        if (!analysis || analysis.error) return false;
        if (typeof analysis.exactBest === 'boolean') return analysis.exactBest;
        const loss = Number.isFinite(analysis.loss)
            ? Math.max(0, analysis.loss)
            : Math.max(0,
                (Number(analysis.bestScore) || 0) - (Number(analysis.playedScore) || 0));
        return loss <= REVIEW_BEST_EPSILON &&
            sameReviewMove(
                analysis.best, current.move,
                bestPromotion || null, playedPromotion || null
            );
    }

    /**
     * The after-move board view. The played move is always marked; the best
     * move gets its own mark only when it is a different move (squares and
     * promotion type+suit) and its analysis is ready.
     */
    viewOf(current) {
        if (!current || !current.state) return null;
        const view = Object.assign({}, current.state);
        view.lastMove = null;
        view.spawnEvents = [];
        view.reviewMarks = null;
        if (!current.move) return view;
        const played = {
            from: { ...current.move.from },
            to: { ...current.move.to }
        };
        const analysis = current.analysis;
        const bestPromotion = analysis ? this.bestPromotionFor(current, analysis) : null;
        const playedPromotion = this.playedPromotionFor(current);
        const exactBest = analysis
            ? this.isExactBestRecord(current, bestPromotion, playedPromotion)
            : false;
        const best = analysis && !analysis.error && analysis.best &&
            analysis.best.from && analysis.best.to &&
            !exactBest &&
            !sameReviewMove(
                analysis.best, current.move, bestPromotion, playedPromotion)
            ? { from: { ...analysis.best.from }, to: { ...analysis.best.to } }
            : null;
        view.reviewMarks = { played, best };
        return view;
    }

    /**
     * Side to move in the first recorded position. A truncated session starts
     * with any colour, so `plies[0].color` wins over the turn parity; an empty
     * history falls back to `states[0].turn` or white.
     */
    startColor() {
        const session = this.session;
        if (!session) return 'white';
        if (session.plies && session.plies.length && session.plies[0].color) {
            return session.plies[0].color;
        }
        if (session.states && session.states[0] && session.states[0].turn) {
            return session.states[0].turn;
        }
        return 'white';
    }

    renderTimeline() {
        const refs = this.refs;
        if (!refs.timeline || !this.session) return;

        if (refs.result) {
            const parts = [describeResult(this.session)];
            parts.push(pliesLabel(this.session.plies.length));
            if (this.session.truncated > 0) {
                parts.push(`первые ${this.session.truncated} не показаны`);
            }
            refs.result.textContent = parts.join(' · ');
        }

        const rows = [];
        const startSide = this.sideInfo(this.startColor());
        const series = evalSeries(
            this.session, this.session.analysis, MATE_THRESHOLD, EVAL_BAR_SCALE);
        this.entries.forEach((entry, entryIndex) => {
            if (entry.type === 'start') {
                rows.push(
                    `<button type="button" class="review-row review-row-start" data-entry="${entryIndex}" aria-label="Начальная позиция, ход ${startSide.genitive}">` +
                    `<span class="review-row-num">⚑</span>` +
                    `<span class="review-row-move">Начальная позиция · ход ${startSide.genitive}</span>` +
                    `<span class="review-badge badge-none" aria-hidden="true"></span>` +
                    `</button>`
                );
                return;
            }
            if (entry.type === 'final') {
                const label = describeResult(this.session);
                rows.push(
                    `<button type="button" class="review-row review-row-final" data-entry="${entryIndex}" aria-label="Конечная позиция: ${escapeHtml(label)}">` +
                    `<span class="review-row-num">🏁</span>` +
                    `<span class="review-row-move">Конечная позиция</span>` +
                    `<span class="review-badge badge-none" aria-hidden="true"></span>` +
                    `</button>`
                );
                return;
            }
            if (entry.type === 'event') {
                rows.push(
                    `<button type="button" class="review-row review-row-event" data-entry="${entryIndex}">` +
                    `<span class="review-row-num">•</span>` +
                    `<span class="review-row-move">${escapeHtml(entry.event.text)}</span>` +
                    `</button>`
                );
                return;
            }
            const ply = this.session.plies[entry.ply];
            const side = this.sideInfo(ply.color);
            const badge = this.badgeFor(entry.ply);
            const label = this.badgeLabelFor(entry.ply);
            const delta = series.deltas[entry.ply];
            const deltaText = formatEvalDelta(delta);
            const deltaAria = formatEvalDeltaAria(delta);
            const badgeHtml = badge
                ? `<span class="review-badge badge-${badge.key}" title="${escapeHtml(label || badge.label)}">${badge.icon}</span>`
                : '<span class="review-badge badge-none" aria-hidden="true"></span>';
            const aria = `Ход ${ply.index} (${side.word}): ${notationForAria(ply.notation)}` +
                `, ${deltaAria}` +
                (label ? `, ${label}` : '');
            rows.push(
                `<button type="button" class="review-row" data-entry="${entryIndex}" aria-label="${escapeHtml(aria)}">` +
                `<span class="review-row-num">${ply.index}.</span>` +
                `<span class="review-side review-side-${side.key}" aria-hidden="true">${side.marker}</span>` +
                `<span class="review-row-move">${escapeHtml(ply.notation)}</span>` +
                `<span class="review-row-delta">(${escapeHtml(deltaText)})</span>` +
                badgeHtml +
                `</button>`
            );
        });
        // Rebuilding the list must not drop focus: the row that had it is
        // re-focused after the render (arrow-key navigation keeps working).
        const active = this.doc ? this.doc.activeElement : null;
        const focusedEntry = active && refs.timeline.contains(active) &&
            active.dataset && active.dataset.entry !== undefined
            ? String(active.dataset.entry)
            : null;
        refs.timeline.innerHTML = rows.join('');
        if (focusedEntry !== null) {
            const focusedRow = refs.timeline.querySelector(`[data-entry="${focusedEntry}"]`);
            if (focusedRow && typeof focusedRow.focus === 'function') {
                focusedRow.focus({ preventScroll: true });
            }
        }

        const pending = this.queueIndices().some(index => !this.session.analysis.has(index));
        if (refs.resumeBtn) refs.resumeBtn.hidden = !pending || this.running;
        this.updateCounter();
        this.updateTimelineHighlight();
        this.updateEvalBar();
    }

    updateTimelineHighlight() {
        const refs = this.refs;
        if (!refs.timeline) return;
        const rows = refs.timeline.querySelectorAll('[data-entry]');
        let currentRow = null;
        rows.forEach(row => {
            const isCurrent = Number(row.dataset.entry) === this.current;
            row.classList.toggle('current', isCurrent);
            if (isCurrent) currentRow = row;
        });
        // Scroll only the timeline itself. `scrollIntoView` would also scroll
        // the page and push the board out of the viewport on stacked layouts.
        // Both axes are handled so the same code serves the vertical and the
        // horizontal mobile timeline (§17.16.3); one axis is always a no-op.
        if (currentRow) {
            const listRect = refs.timeline.getBoundingClientRect();
            const rowRect = currentRow.getBoundingClientRect();
            if (rowRect.top < listRect.top) {
                refs.timeline.scrollTop -= listRect.top - rowRect.top;
            } else if (rowRect.bottom > listRect.bottom) {
                refs.timeline.scrollTop += rowRect.bottom - listRect.bottom;
            }
            if (rowRect.left < listRect.left) {
                refs.timeline.scrollLeft -= listRect.left - rowRect.left;
            } else if (rowRect.right > listRect.right) {
                refs.timeline.scrollLeft += rowRect.right - listRect.right;
            }
        }
    }

    updateCounter() {
        if (!this.refs.counter || !this.session) return;
        const kept = this.session.plies.length;
        const total = Number.isInteger(this.session.totalPlies)
            ? this.session.totalPlies
            : kept + (this.session.truncated || 0);
        const entry = this.entries[this.current];
        let plyNumber = 0;
        if (entry) {
            if (entry.type === 'start') {
                // Absolute number of the position before the first kept ply:
                // 0 for a full session, `truncated` for a cut one (M14/S1).
                plyNumber = Number.isInteger(this.session.truncated)
                    ? this.session.truncated
                    : 0;
            } else if (entry.type === 'move') {
                plyNumber = this.session.plies[entry.ply].index;
            } else if (entry.type === 'final') {
                plyNumber = total;
            } else {
                plyNumber = (this.session.plies[entry.event.afterIndex] || { index: 1 }).index;
            }
        }
        this.refs.counter.textContent = `${plyNumber} / ${total}`;
    }

    updateCard(current) {
        const refs = this.refs;
        if (!refs.currentCard) return;
        const retry = '<button type="button" class="btn-text-action review-retry" data-action="retry">Повторить</button>';

        if (current.start) {
            refs.currentCard.innerHTML =
                `<p class="review-current-title">Начальная позиция</p>` +
                `<p class="review-current-text">Позиция до первого хода</p>`;
            return;
        }
        if (current.final) {
            refs.currentCard.innerHTML =
                `<p class="review-current-title">Конечная позиция</p>` +
                `<p class="review-current-text">${escapeHtml(describeResult(this.session))}</p>`;
            return;
        }
        if (current.event) {
            refs.currentCard.innerHTML =
                `<p class="review-current-title">Событие</p>` +
                `<p class="review-current-text">${escapeHtml(current.event.text)}</p>`;
            return;
        }
        if (!current.move) {
            refs.currentCard.textContent = '';
            return;
        }

        const analysis = current.analysis;
        const played = escapeHtml(current.move.notation);
        const side = this.sideInfo(current.move.color);
        if (!analysis) {
            refs.currentCard.innerHTML =
                `<p class="review-current-title">Ход ${current.move.index} — ${side.word}</p>` +
                `<p class="review-current-text">${played}</p>` +
                `<p class="review-current-note">Анализ хода ещё не готов.</p>`;
            return;
        }
        if (analysis.error) {
            refs.currentCard.innerHTML =
                `<p class="review-current-title">Ход ${current.move.index} — ${side.word}</p>` +
                `<p class="review-current-text">${played}</p>` +
                `<p class="review-current-note">Не удалось посчитать этот ход. ${retry}</p>`;
            return;
        }

        const badge = REVIEW_BADGES[analysis.badge] || REVIEW_BADGES.pending;
        const label = analysis.badgeLabel || badge.label;
        // The best move is an alternative from the *before* position: on the
        // after-move board its source square may already be empty (§17.12).
        const sourceBoard = (current.before && current.before.board) || current.state.board;
        // Review mode now scores Q/N/R/B as separate root candidates (M13), so
        // the stored promotion type is used instead of assuming a queen.
        const bestPromotion = this.bestPromotionFor(current, analysis);
        const playedPromotion = this.playedPromotionFor(current);
        const exactBest = this.isExactBestRecord(current, bestPromotion, playedPromotion);
        const message = this.reviewMessageFor(
            current, analysis, bestPromotion, playedPromotion);
        const messageHtml = message
            ? `<p class="review-current-message">${escapeHtml(message)}</p>`
            : '';
        const bestLabel = moveLabel(sourceBoard, analysis.best, bestPromotion);
        const bestSuffix = analysis.bestGivesMate ? '#' : (analysis.bestGivesCheck ? '+' : '');
        const playedLabel = moveLabel(sourceBoard, current.move, playedPromotion);
        const playedSuffix = analysis.givesMate ? '#' : (analysis.givesCheck ? '+' : '');
        // `exactBest` is the single source of truth for both the badge and
        // the card: «Лучший ход» is printed only for an exact best move. A
        // different move (or a legacy inconsistent record) shows the real
        // alternative instead.
        const bestLead = exactBest ? 'Лучший ход' : 'Лучшая альтернатива';
        const bestText = exactBest
            ? playedLabel + playedSuffix
            : bestLabel + bestSuffix;
        const promotionDiff = sameSquare(analysis.best, current.move) &&
            !samePromotion(bestPromotion, playedPromotion);
        const promotionNote = promotionDiff
            ? `<p class="review-current-line review-promotion-diff">` +
              `Различие превращений: лучшее — <strong>${escapeHtml(promotionLabel(bestPromotion))}</strong>, ` +
              `сыграно — <strong>${escapeHtml(promotionLabel(playedPromotion))}</strong>.</p>`
            : '';

        const legend =
            `<p class="review-current-note review-legend">` +
            `<span class="review-legend-played review-arrow-key">— Сыграно</span> · ` +
            `<span class="review-legend-best review-arrow-key">⇢ ${bestLead}</span></p>`;

        refs.currentCard.innerHTML =
            `<p class="review-current-title">Ход ${current.move.index} — ${side.word} <span class="review-badge badge-${badge.key}">${badge.icon}</span> ${escapeHtml(label)}</p>` +
            messageHtml +
            `<p class="review-current-line">${bestLead}: <strong>${escapeHtml(bestText)}</strong></p>` +
            promotionNote +
            `<p class="review-current-line">Сыграно: <strong>${played}</strong></p>` +
            legend;
    }

    /* --------------------------------------------------------------- arrow */

    /**
     * Two independent arrows on the after-move board (§17.12): the played move
     * (green, solid) is always drawn, the best move (amber, dashed) only when
     * its analysis is ready and it differs from the played move.
     */
    updateArrows(current) {
        const move = current.move;
        if (!move || !move.from || !move.to) {
            this.hideArrows();
            return;
        }
        this.showPlayedArrow(move);
        const analysis = current.analysis;
        const best = analysis && !analysis.error ? analysis.best : null;
        if (best && best.from && best.to) {
            const bestPromotion = this.bestPromotionFor(current, analysis);
            const playedPromotion = this.playedPromotionFor(current);
            const exactBest = this.isExactBestRecord(current, bestPromotion, playedPromotion);
            const differentMove = !sameReviewMove(
                best, move, bestPromotion, playedPromotion);
            // Different promotions on the same cells differ as moves, but a
            // second arrow would just overlap the first; the card carries the
            // promotion difference explicitly. A best move on other cells
            // keeps its own arrow as before.
            if (!exactBest && differentMove && !sameSquare(best, move)) {
                this.showBestArrow(best);
                return;
            }
        }
        this.hideBestArrow();
    }

    setArrowLine(line, move) {
        if (!line) return;
        const flip = !!this.app.isFlipped;
        const x1 = (flip ? 7 - move.from.c : move.from.c) + 0.5;
        const y1 = (flip ? 7 - move.from.r : move.from.r) + 0.5;
        const x2 = (flip ? 7 - move.to.c : move.to.c) + 0.5;
        const y2 = (flip ? 7 - move.to.r : move.to.r) + 0.5;
        line.setAttribute('x1', String(x1));
        line.setAttribute('y1', String(y1));
        line.setAttribute('x2', String(x2));
        line.setAttribute('y2', String(y2));
    }

    showPlayedArrow(move) {
        const refs = this.refs;
        if (!refs.arrowSvg || !refs.arrowPlayedLine || !move || !move.from || !move.to) return;
        this.setArrowLine(refs.arrowPlayedLine, move);
        refs.arrowPlayedLine.removeAttribute('hidden');
        this.syncArrowSvg();
    }

    showBestArrow(move) {
        const refs = this.refs;
        if (!refs.arrowSvg || !refs.arrowBestLine || !move || !move.from || !move.to) return;
        this.setArrowLine(refs.arrowBestLine, move);
        refs.arrowBestLine.removeAttribute('hidden');
        this.syncArrowSvg();
    }

    hideBestArrow() {
        if (this.refs.arrowBestLine) this.refs.arrowBestLine.setAttribute('hidden', '');
        this.syncArrowSvg();
    }

    /** The SVG is visible while at least one of its two lines is visible. */
    syncArrowSvg() {
        const refs = this.refs;
        if (!refs.arrowSvg) return;
        const played = !!refs.arrowPlayedLine && !refs.arrowPlayedLine.hasAttribute('hidden');
        const best = !!refs.arrowBestLine && !refs.arrowBestLine.hasAttribute('hidden');
        if (played || best) {
            refs.arrowSvg.removeAttribute('hidden');
            refs.arrowSvg.setAttribute('aria-hidden', 'false');
        } else {
            refs.arrowSvg.setAttribute('hidden', '');
            refs.arrowSvg.setAttribute('aria-hidden', 'true');
        }
    }

    hideArrows() {
        const refs = this.refs;
        if (refs.arrowPlayedLine) refs.arrowPlayedLine.setAttribute('hidden', '');
        if (refs.arrowBestLine) refs.arrowBestLine.setAttribute('hidden', '');
        this.syncArrowSvg();
    }

    /* ------------------------------------------------------------ navigation */

    currentPlyNumber() {
        if (!this.session || !this.entries.length) return null;
        const entry = this.entries[this.current];
        if (!entry) return null;
        if (entry.type === 'start') return 0;
        if (entry.type === 'final') return null;
        if (entry.type === 'move') return this.session.plies[entry.ply].index;
        const ply = this.session.plies[entry.event.afterIndex];
        return ply ? ply.index : null;
    }
}

/**
 * Chess Durak - Main Application Controller
 */
/**
 * Terminal states are detected from fields, not `isGameOver()`: review passes
 * a compact snapshot that has no engine methods (M19/S1).
 */
function isTerminalState(state) {
    return !!state && (state.status === 'checkmate' ||
        state.status === 'stalemate' || state.status === 'repetition');
}

/** Player-facing outcome for a terminal panel; `null` while the game runs. */
function playerOutcome(state, color) {
    if (!isTerminalState(state)) return null;
    if (state.winner === 'draw') {
        let text = 'Ничья';
        if (state.drawReason === 'suits_agreement') text = 'Ничья по мастям';
        else if (state.drawReason === 'agreement') text = 'Ничья: повторение';
        else if (state.drawReason === 'stalemate') text = 'Ничья: пат';
        else if (state.drawReason === 'repetition') text = 'Ничья: повторение';
        return { text, color: 'var(--text-secondary)' };
    }
    if (!state.winner) {
        return { text: 'Партия завершена', color: 'var(--text-secondary)' };
    }
    const won = state.winner === color;
    if (state.status === 'checkmate') {
        return {
            text: won ? 'Мат! Победа' : 'Мат! Поражение',
            color: won ? '#22c55e' : '#f43f5e'
        };
    }
    return {
        text: won ? 'Победа' : 'Поражение',
        color: won ? '#22c55e' : '#f43f5e'
    };
}

/** «Скрытый банк» lives in the normalized game config of the game/snapshot. */
function isBankHidden(state) {
    return state?.gameConfig?.hiddenBank === true;
}

/** Full accessible description of a bank card (neutral: no player color). */
function bankCardLabel(card) {
    const type = card && card.type;
    const name = PIECE_NAMES[type] || 'Фигура';
    const suitInfo = card && card.suit && SUITS[card.suit] ? SUITS[card.suit] : null;
    const suit = suitInfo ? suitInfo.name : 'без масти';
    const bishop = type === 'B' && card.squareColor
        ? (card.squareColor === 'light' ? 'белопольный' : 'чернопольный')
        : '';
    return bishop ? `${name} (${bishop}, ${suit})` : `${name} (${suit})`;
}

function sameBankPreviewCard(a, b) {
    return !!a && !!b &&
        a.type === b.type &&
        a.suit === b.suit &&
        (a.squareColor || null) === (b.squareColor || null);
}

class ChessDurakApp {
    constructor() {
        this.engine = new GameEngine();
        this.ai = new ChessDurakAI(this.engine);

        this.gameMode = 'hotseat'; // 'hotseat' | 'ai-white' | 'ai-black' | 'tutorial' | 'custom'
        this.difficulty = 'medium';
        this.aiSelectedSide = 'white'; // 'white' | 'black' | 'random'
        this.aiSelectedDiff = 'medium';// 'easy' | 'medium' | 'hard'
        // «Сырой» выбор стороны для активной ИИ-партии: 'random' здесь
        // означает, что каждая новая партия бросает жребий заново.
        this.aiSidePreference = null;  // 'white' | 'black' | 'random' | null
        this.customGameConfig = null;  // Last successfully started custom configuration

        // Custom opponent: committed state of the current game
        this.customOpponent = 'human';        // 'human' | 'ai'
        this.customAiSide = 'white';          // 'white' | 'black'
        this.customAiDifficulty = 'medium';   // 'easy' | 'medium' | 'hard'

        // Custom opponent: draft shown in the settings modal
        this.customOpponentDraft = 'human';

        // AI settings modal context
        this.aiModalContext = 'standard';     // 'standard' | 'custom'
        this.aiModalReturnToCustom = false;   // opened from the custom settings modal

        this.isFlipped = false;
        this.selectedSquare = null;    // { r, c }
        this.legalMoves = [];          // array of { r, c, isCapture }
        this.isAiThinking = false;
        this.hintSquares = null;       // { from: {r,c}, to: {r,c} }
        this.tutorialStep = 1;
        this.animatedPieceIds = new Set(); // Track pieces that already animated spawn
        this.aiTimer = null;           // Timeout id for AI turn
        this.gameToken = 0;            // Game session token to prevent race conditions
        this.toastTimer = null;         // Timeout id for the transient in-board notification
        this.reviewMode = false;        // Post-game review: board is read-only
        this.review = null;             // ReviewController instance

        this.initDOMElements();
        this.initModalLayer();
        this.bindEvents();
        this.review = new ReviewController(this);
        this.startNewGame();
    }

    initDOMElements() {
        this.dom = {
            board: document.getElementById('chessBoard'),
            boardContainer: document.getElementById('boardContainer'),
            ranksLeft: document.getElementById('ranksLeft'),
            ranksRight: document.getElementById('ranksRight'),
            filesTop: document.getElementById('filesTop'),
            filesBottom: document.getElementById('filesBottom'),
            deckCounter: document.getElementById('deckCounter'),
            deckNext: document.getElementById('deckNext'),

            // Top player
            topPlayerCard: document.getElementById('topPlayerCard'),
            topPlayerAvatar: document.getElementById('topPlayerAvatar'),
            topPlayerName: document.getElementById('topPlayerName'),
            topPlayerStatus: document.getElementById('topPlayerStatus'),
            topReserveCount: document.getElementById('topReserveCount'),
            topReserveSlots: document.getElementById('topReserveSlots'),
            topCapturesList: document.getElementById('topCapturesList'),

            // Bottom player
            bottomPlayerCard: document.getElementById('bottomPlayerCard'),
            bottomPlayerAvatar: document.getElementById('bottomPlayerAvatar'),
            bottomPlayerName: document.getElementById('bottomPlayerName'),
            bottomPlayerStatus: document.getElementById('bottomPlayerStatus'),
            bottomReserveCount: document.getElementById('bottomReserveCount'),
            bottomReserveSlots: document.getElementById('bottomReserveSlots'),
            bottomCapturesList: document.getElementById('bottomCapturesList'),

            // Controls
            gameMenuBtn: document.getElementById('gameMenuBtn'),
            gameMenuPanel: document.getElementById('gameMenuPanel'),
            newGameBtn: document.getElementById('newGameBtn'),
            flipBoardBtn: document.getElementById('flipBoardBtn'),
            soundToggleBtn: document.getElementById('soundToggleBtn'),
            soundIcon: document.getElementById('soundIcon'),
            rulesBtn: document.getElementById('rulesBtn'),
            closeRulesBtn: document.getElementById('closeRulesBtn'),
            gotItRulesBtn: document.getElementById('gotItRulesBtn'),
            rulesModal: document.getElementById('rulesModal'),

            // Promotion Modal
            promotionModal: document.getElementById('promotionModal'),
            promotionGrid: document.getElementById('promotionGrid'),

            // Mode buttons & AI Status
            modeButtons: document.querySelectorAll('.mode-btn'),
            modeHotseatBtn: document.getElementById('modeHotseatBtn'),
            modeAiBtn: document.getElementById('modeAiBtn'),
            modeTutorialBtn: document.getElementById('modeTutorialBtn'),
            modeCustomBtn: document.getElementById('modeCustomBtn'),
            aiActiveStatus: document.getElementById('aiActiveStatus'),
            aiStatusTag: document.getElementById('aiStatusTag'),
            changeAiSettingsBtn: document.getElementById('changeAiSettingsBtn'),

            // Custom Game Settings Modal
            customSettingsModal: document.getElementById('customSettingsModal'),
            closeCustomSettingsBtn: document.getElementById('closeCustomSettingsBtn'),
            cancelCustomSettingsBtn: document.getElementById('cancelCustomSettingsBtn'),
            startCustomGameBtn: document.getElementById('startCustomGameBtn'),
            customSuitCheckboxes: document.querySelectorAll('.custom-suit-checkbox'),
            customPieceCheckboxes: document.querySelectorAll('.custom-piece-checkbox'),
            customBankSlider: document.getElementById('customBankSlider'),
            customHiddenBankCheckbox: document.getElementById('customHiddenBankCheckbox'),
            customBankValue: document.getElementById('customBankValue'),
            customBankMaxLabel: document.getElementById('customBankMaxLabel'),
            customSummaryTotal: document.getElementById('customSummaryTotal'),
            customSummaryBank: document.getElementById('customSummaryBank'),
            customSummaryUnused: document.getElementById('customSummaryUnused'),
            customSummaryTopUpRow: document.getElementById('customSummaryTopUpRow'),
            customSummaryTopUp: document.getElementById('customSummaryTopUp'),
            customTopUpHint: document.getElementById('customTopUpHint'),
            customSettingsError: document.getElementById('customSettingsError'),
            customOpponentBtns: document.querySelectorAll('.custom-opponent-btn'),

            // AI Settings Modal
            aiSettingsModal: document.getElementById('aiSettingsModal'),
            closeAiSettingsBtn: document.getElementById('closeAiSettingsBtn'),
            cancelAiSettingsBtn: document.getElementById('cancelAiSettingsBtn'),
            startAiGameBtn: document.getElementById('startAiGameBtn'),
            sideOptionBtns: document.querySelectorAll('.side-option-btn[data-side]'),
            diffOptionBtns: document.querySelectorAll('.diff-option-btn'),

            // Tutorial Card & Modal
            tutorialCard: document.getElementById('tutorialCard'),
            tutorialTipText: document.getElementById('tutorialTipText'),
            tutorialHintBtn: document.getElementById('tutorialHintBtn'),
            tutorialUndoBtn: document.getElementById('tutorialUndoBtn'),
            openTutorialLessonsBtn: document.getElementById('openTutorialLessonsBtn'),
            tutorialModal: document.getElementById('tutorialModal'),
            closeTutorialBtn: document.getElementById('closeTutorialBtn'),
            tutorialPrevBtn: document.getElementById('tutorialPrevBtn'),
            tutorialNextBtn: document.getElementById('tutorialNextBtn'),
            tutorialStepDots: document.getElementById('tutorialStepDots'),
            tutorialSteps: document.querySelectorAll('.tutorial-step'),

            // History
            historyTableBody: document.getElementById('historyTableBody'),

            // Victory Modal
            victoryModal: document.getElementById('victoryModal'),
            closeVictoryBtn: document.getElementById('closeVictoryBtn'),
            viewBoardBtn: document.getElementById('viewBoardBtn'),
            victoryTitle: document.getElementById('victoryTitle'),
            victoryDesc: document.getElementById('victoryDesc'),
            victoryIcon: document.getElementById('victoryIcon'),
            playAgainBtn: document.getElementById('playAgainBtn'),

            // Draw Offer Modal (Threefold Repetition)
            drawOfferModal: document.getElementById('drawOfferModal'),
            acceptDrawBtn: document.getElementById('acceptDrawBtn'),
            declineDrawBtn: document.getElementById('declineDrawBtn'),

            // Suit Draw Offer Modal (Empty bank, disjoint suits)
            suitDrawModal: document.getElementById('suitDrawModal'),
            acceptSuitDrawBtn: document.getElementById('acceptSuitDrawBtn'),
            declineSuitDrawBtn: document.getElementById('declineSuitDrawBtn'),

            // Promotion prompt (changes when suits are reset)
            promotionPrompt: document.getElementById('promotionPrompt'),

            // Ephemeral in-board notification
            gameToast: document.getElementById('gameToast')
        };
    }

    /* ------------------------------------------------------------- dialogs */

    getAppModals() {
        return [
            this.dom.rulesModal,
            this.dom.aiSettingsModal,
            this.dom.customSettingsModal,
            this.dom.tutorialModal,
            this.dom.promotionModal,
            this.dom.victoryModal,
            this.dom.drawOfferModal,
            this.dom.suitDrawModal
        ].filter(Boolean);
    }

    setAttr(element, name, value) {
        if (element && typeof element.setAttribute === 'function') {
            element.setAttribute(name, value);
        }
    }

    /** Prepares every app modal once: closed, hidden from AX, labelled. */
    initModalLayer() {
        this.modalStack = [];
        this.modalOpeners = new Map();

        this.getAppModals().forEach((modal, index) => {
            this.setAttr(modal, 'role', 'dialog');
            this.setAttr(modal, 'aria-modal', 'true');

            const heading = typeof modal.querySelector === 'function'
                ? modal.querySelector('h2, h3')
                : null;
            if (heading) {
                if (!heading.id) heading.id = `app-modal-title-${index + 1}`;
                this.setAttr(modal, 'aria-labelledby', heading.id);
            }

            this.setModalClosed(modal);
        });

        // Capture phase: hidden dialogs never receive a click, and the top
        // dialog owns Tab/Escape before any other document handler.
        document.addEventListener('keydown', (event) => this.onModalKeyDown(event), true);
        document.addEventListener('click', (event) => this.onModalClickCapture(event), true);
    }

    setModalClosed(modal) {
        if (!modal) return;
        modal.classList.remove('open');
        modal.classList.remove('modal-stacked');
        modal.classList.remove('modal-behind');
        this.setAttr(modal, 'aria-hidden', 'true');
        modal.inert = true;
    }

    isModalOpen(modal) {
        return Boolean(modal && modal.classList &&
            typeof modal.classList.contains === 'function' &&
            modal.classList.contains('open'));
    }

    modalContains(modal, element) {
        return Boolean(modal && element &&
            typeof modal.contains === 'function' &&
            modal.contains(element));
    }

    openModal(modal, options = {}) {
        if (!modal) return;

        if (this.modalStack.includes(modal)) {
            // Re-opening a lower dialog brings it back to the top of the stack.
            if (this.modalStack[this.modalStack.length - 1] !== modal) {
                this.modalStack.splice(this.modalStack.indexOf(modal), 1);
                this.modalStack.push(modal);
                this.updateModalStackClasses();
            }
            this.focusModal(modal);
            return;
        }

        const active = document.activeElement;
        const opener = options.opener || (
            active && active !== document.body && active !== document.documentElement
                ? active
                : null
        );
        if (opener) this.modalOpeners.set(modal, opener);

        modal.classList.add('open');
        this.setAttr(modal, 'aria-hidden', 'false');
        modal.inert = false;

        this.modalStack.push(modal);
        // Move focus into the new dialog before the dialog below is hidden
        // from assistive technology, so no focused node sits in aria-hidden.
        this.focusModal(modal);
        this.updateModalStackClasses();
    }

    closeModal(modal, options = {}) {
        if (!modal) return;

        const index = this.modalStack.indexOf(modal);
        const wasOpen = this.isModalOpen(modal) || index !== -1;
        const wasTop = index === this.modalStack.length - 1;
        const shouldReturn = wasOpen && options.returnFocus !== false;

        if (index !== -1) this.modalStack.splice(index, 1);
        // The dialog below becomes active before focus can return into it.
        this.updateModalStackClasses();

        if (shouldReturn && (wasTop || this.modalStack.length === 0)) {
            this.restoreModalFocus(modal);
        } else {
            this.modalOpeners.delete(modal);
            // Never leave focus inside a dialog that is about to be hidden.
            if (wasTop && this.modalContains(modal, document.activeElement)) {
                const fallback = this.dom.gameMenuBtn;
                if (fallback && typeof fallback.focus === 'function' &&
                    this.isElementVisible(fallback)) {
                    fallback.focus({ preventScroll: true });
                } else if (document.activeElement &&
                    typeof document.activeElement.blur === 'function') {
                    document.activeElement.blur();
                }
            }
        }

        modal.classList.remove('open');
        modal.classList.remove('modal-stacked');
        modal.classList.remove('modal-behind');
        this.setAttr(modal, 'aria-hidden', 'true');
        modal.inert = true;
    }

    /** Closes every app dialog without moving focus into a hidden layer. */
    closeAllModals() {
        while (this.modalStack.length > 0) {
            const modal = this.modalStack[this.modalStack.length - 1];
            this.closeModal(modal, { returnFocus: false });
        }
        this.getAppModals().forEach(modal => {
            if (this.isModalOpen(modal)) {
                this.closeModal(modal, { returnFocus: false });
            }
        });

        const active = document.activeElement;
        const activeModal = active && active.closest
            ? active.closest('.modal-overlay')
            : null;
        if (activeModal && !activeModal.classList.contains('open')) {
            const fallback = this.dom.gameMenuBtn;
            if (fallback && typeof fallback.focus === 'function' && this.isElementVisible(fallback)) {
                fallback.focus({ preventScroll: true });
            }
        }
    }

    updateModalStackClasses() {
        this.getAppModals().forEach(modal => {
            modal.classList.remove('modal-stacked');
            modal.classList.remove('modal-behind');
        });

        const topIndex = this.modalStack.length - 1;
        this.modalStack.forEach((modal, index) => {
            const isTop = index === topIndex;
            if (this.modalStack.length > 1) {
                modal.classList.add(isTop ? 'modal-stacked' : 'modal-behind');
            }
            // Only the top dialog is interactive; a visible dialog below it
            // stays on screen but must not take focus or clicks.
            if (isTop) {
                modal.inert = false;
                this.setAttr(modal, 'aria-hidden', 'false');
            } else {
                modal.inert = true;
                this.setAttr(modal, 'aria-hidden', 'true');
            }
        });
    }

    focusModal(modal) {
        if (!modal) return;

        const closeBtn = typeof modal.querySelector === 'function'
            ? modal.querySelector('.modal-close')
            : null;
        let target = closeBtn;
        if (!target && typeof modal.querySelector === 'function') {
            target = modal.querySelector('h2, h3');
        }

        if (target) {
            const hasTabIndex = typeof target.hasAttribute === 'function'
                ? target.hasAttribute('tabindex')
                : true;
            if (!hasTabIndex && target.tagName !== 'BUTTON') {
                this.setAttr(target, 'tabindex', '-1');
            }
            if (typeof target.focus === 'function') {
                target.focus({ preventScroll: true });
                return;
            }
        }

        const first = this.getFocusable(modal)[0];
        if (first) first.focus({ preventScroll: true });
    }

    getFocusable(modal) {
        if (!modal || typeof modal.querySelectorAll !== 'function') return [];
        const selector = 'button:not([disabled]):not([hidden]), [href], ' +
            'input:not([disabled]):not([hidden]), ' +
            'select:not([disabled]):not([hidden]), ' +
            'textarea:not([disabled]):not([hidden]), ' +
            '[tabindex]:not([tabindex="-1"])';
        return Array.from(modal.querySelectorAll(selector)).filter(element =>
            element && !element.hidden && this.isElementVisible(element)
        );
    }

    isElementVisible(element) {
        if (!element) return false;
        if (typeof element.isConnected === 'boolean' && !element.isConnected) return false;

        const modal = element.closest ? element.closest('.modal-overlay') : null;
        if (modal && !modal.classList.contains('open')) return false;
        if (element.closest && element.closest('[inert]')) return false;

        if (typeof window !== 'undefined' && window.getComputedStyle) {
            const style = window.getComputedStyle(element);
            if (style.display === 'none' || style.visibility === 'hidden') {
                return false;
            }
        }

        if (typeof element.checkVisibility === 'function') {
            try {
                // Opacity is intentionally not checked: a dialog is focusable
                // while its 0.25s fade-in is still running.
                if (!element.checkVisibility()) {
                    return false;
                }
            } catch (err) {
                // Older engines may not implement checkVisibility.
            }
        }
        if (typeof element.getClientRects === 'function' &&
            element.getClientRects().length === 0) {
            return false;
        }
        return true;
    }

    restoreModalFocus(modal) {
        const opener = this.modalOpeners.get(modal);
        this.modalOpeners.delete(modal);

        const openerUsable = opener && !this.modalContains(modal, opener) &&
            this.isElementVisible(opener);
        let target = openerUsable ? opener : this.dom.gameMenuBtn;
        if (!this.isElementVisible(target)) target = this.dom.gameMenuBtn;
        if (target && typeof target.focus === 'function') {
            target.focus({ preventScroll: true });
        }
    }

    onModalKeyDown(event) {
        if (this.modalStack.length === 0) return;
        const top = this.modalStack[this.modalStack.length - 1];

        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            // These two require an explicit choice and cannot be dismissed.
            if (top === this.dom.suitDrawModal || top === this.dom.promotionModal) return;
            this.closeTopModal();
            return;
        }

        if (event.key !== 'Tab') return;

        const focusables = this.getFocusable(top);
        if (focusables.length === 0) {
            event.preventDefault();
            return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        const inside = this.modalContains(top, active);
        // Focus may start on the dialog heading (tabindex="-1"), which is not
        // part of the focusable list. Treat it as being before the first item.
        const activeIndex = focusables.indexOf(active);

        if (event.shiftKey) {
            if (!inside || activeIndex <= 0) {
                event.preventDefault();
                last.focus({ preventScroll: true });
            }
        } else if (!inside || activeIndex === -1 || activeIndex === focusables.length - 1) {
            event.preventDefault();
            first.focus({ preventScroll: true });
        }
    }

    onModalClickCapture(event) {
        const target = event.target;
        const modal = target && target.closest
            ? target.closest('.modal-overlay')
            : null;
        if (!modal || modal.classList.contains('open')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
    }

    closeTopModal() {
        const top = this.modalStack[this.modalStack.length - 1];
        if (!top) return;

        if (top === this.dom.aiSettingsModal) {
            this.closeAiSettings();
        } else if (top === this.dom.customSettingsModal) {
            this.closeCustomSettings();
        } else if (top === this.dom.drawOfferModal) {
            this.closeDrawOfferModal();
        } else {
            this.closeModal(top);
        }
    }

    closeDrawOfferModal() {
        if (!this.isModalOpen(this.dom.drawOfferModal)) return;
        this.closeModal(this.dom.drawOfferModal);
        // Closing without a choice is a refusal, exactly like the backdrop.
        // The engine remembers the refusal and unblocks makeMove().
        this.engine.resolveRepetition(false);
        this.checkTriggerAI();
    }

    bindEvents() {
        // Floating game menu (Rules / Sound / Flip / New game)
        if (this.dom.gameMenuBtn && this.dom.gameMenuPanel) {
            this.dom.gameMenuBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleGameMenu();
            });

            // Choosing any menu item performs its own action and closes the menu.
            // If the item opened a dialog, the dialog owns focus: do not pull
            // it back to the menu trigger.
            this.dom.gameMenuPanel.addEventListener('click', (e) => {
                if (e.target.closest('button')) {
                    const dialogOpened = this.modalStack && this.modalStack.length > 0;
                    this.closeGameMenu(!dialogOpened);
                }
            });

            // Keyboard navigation inside the menu
            this.dom.gameMenuPanel.addEventListener('keydown', (e) => {
                const items = Array.from(this.dom.gameMenuPanel.querySelectorAll('button'));
                if (items.length === 0) return;
                const index = items.indexOf(document.activeElement);
                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    items[index < 0 ? 0 : (index + 1) % items.length].focus();
                } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    items[index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length].focus();
                } else if (e.key === 'Home') {
                    e.preventDefault();
                    items[0].focus();
                } else if (e.key === 'End') {
                    e.preventDefault();
                    items[items.length - 1].focus();
                }
            });

            // A click outside the menu and its trigger closes the menu
            document.addEventListener('click', (e) => {
                if (!this.dom.gameMenuPanel.classList.contains('open')) return;
                if (this.dom.gameMenuBtn.contains(e.target) ||
                    this.dom.gameMenuPanel.contains(e.target)) return;
                this.closeGameMenu();
            });

            // Escape closes the menu and returns focus to its trigger
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && this.dom.gameMenuPanel.classList.contains('open')) {
                    this.closeGameMenu(true);
                }
            });
        }

        // Unlock Web Audio on the first explicit gesture. The start-of-game
        // sound runs before any gesture and stays silent because no context
        // exists yet; afterwards notes are scheduled normally.
        const unlockAudio = () => sounds.init();
        document.addEventListener('pointerdown', unlockAudio, { capture: true, once: true });
        document.addEventListener('keydown', unlockAudio, { capture: true, once: true });

        this.dom.newGameBtn.addEventListener('click', () => this.restartGame());
        this.dom.flipBoardBtn.addEventListener('click', () => this.toggleFlipBoard());
        
        this.dom.soundToggleBtn.addEventListener('click', () => {
            sounds.enabled = !sounds.enabled;
            this.dom.soundIcon.textContent = sounds.enabled ? '🔊' : '🔇';
        });

        // Rules modal. The menu panel closes in the same click, so return
        // focus to the always-visible menu trigger, not to the hidden item.
        this.dom.rulesBtn.addEventListener('click', () =>
            this.openModal(this.dom.rulesModal, { opener: this.dom.gameMenuBtn }));
        this.dom.closeRulesBtn.addEventListener('click', () => this.closeModal(this.dom.rulesModal));
        this.dom.gotItRulesBtn.addEventListener('click', () => this.closeModal(this.dom.rulesModal));

        // Victory modal controls
        this.dom.playAgainBtn.addEventListener('click', () => {
            // A hidden dialog must never start a game by a stray Enter.
            if (!this.isModalOpen(this.dom.victoryModal)) return;
            this.closeModal(this.dom.victoryModal, { returnFocus: false });
            this.restartGame();
        });
        if (this.dom.closeVictoryBtn) {
            this.dom.closeVictoryBtn.addEventListener('click', () => this.closeModal(this.dom.victoryModal));
        }
        if (this.dom.viewBoardBtn) {
            this.dom.viewBoardBtn.addEventListener('click', () => {
                this.closeModal(this.dom.victoryModal, { returnFocus: false });
                if (this.review) this.review.open();
            });
        }
        // After the game the history table becomes a review entry point: a
        // click on a move cell opens the review at that half-move.
        if (this.dom.historyTableBody) {
            this.dom.historyTableBody.addEventListener('click', (e) => {
                if (!this.review || !this.engine.isGameOver()) return;
                const cell = e.target && e.target.closest
                    ? e.target.closest('[data-ply]')
                    : null;
                if (!cell) return;
                // Opening the review from history must not leave the victory
                // dialog stacked behind the dock.
                this.closeModal(this.dom.victoryModal, { returnFocus: false });
                this.review.open(Number(cell.dataset.ply), 'history');
            });
        }
        this.dom.victoryModal.addEventListener('click', (e) => {
            if (e.target === this.dom.victoryModal) {
                this.closeModal(this.dom.victoryModal);
            }
        });

        // Draw offer modal controls (Threefold Repetition)
        if (this.dom.acceptDrawBtn) {
            this.dom.acceptDrawBtn.addEventListener('click', () => {
                // A hidden dialog must never end the game by a stray Enter.
                if (!this.isModalOpen(this.dom.drawOfferModal)) return;
                this.closeModal(this.dom.drawOfferModal, { returnFocus: false });
                const resolved = this.engine.resolveRepetition(true);
                if (!resolved.success) {
                    // The dialog can also be opened without an engine-side
                    // pending repetition; keep the legacy terminal-draw result.
                    this.engine.status = 'stalemate';
                    this.engine.winner = 'draw';
                    this.engine.drawReason = 'agreement';
                }
                // Refresh immediately so the player panels reflect the draw
                this.renderAll();
                this.showVictoryModal('Ничья!', 'Партия завершена ничьей по соглашению игроков (троекратное повторение позиции).');
            });
        }
        if (this.dom.declineDrawBtn) {
            this.dom.declineDrawBtn.addEventListener('click', () => {
                if (!this.isModalOpen(this.dom.drawOfferModal)) return;
                this.closeModal(this.dom.drawOfferModal, { returnFocus: false });
                // Refusing once silences the offer for the rest of the game,
                // otherwise it would pop up again on every later move. The
                // engine flag also unblocks makeMove().
                this.engine.resolveRepetition(false);
                // In tutorial mode the bot may still owe a reply
                this.checkTriggerAI();
            });
        }
        if (this.dom.drawOfferModal) {
            this.dom.drawOfferModal.addEventListener('click', (e) => {
                if (e.target === this.dom.drawOfferModal) {
                    this.closeDrawOfferModal();
                }
            });
        }

        // Suit draw offer (empty bank, disjoint suits). It cannot be dismissed
        // without an explicit choice: no backdrop click handler is attached.
        if (this.dom.acceptSuitDrawBtn) {
            this.dom.acceptSuitDrawBtn.addEventListener('click', () => this.acceptSuitDrawOffer());
        }
        if (this.dom.declineSuitDrawBtn) {
            this.dom.declineSuitDrawBtn.addEventListener('click', () => this.declineSuitDrawOffer());
        }

        // Mode Switching: Hotseat
        this.dom.modeHotseatBtn.addEventListener('click', () => {
            this.setActiveModeBtn(this.dom.modeHotseatBtn);
            this.gameMode = 'hotseat';
            this.dom.aiActiveStatus.style.display = 'none';
            this.dom.tutorialCard.style.display = 'none';
            this.isFlipped = false;
            this.startNewGame();
        });

        // Mode Switching: AI
        this.dom.modeAiBtn.addEventListener('click', () => {
            this.openAiSettings('standard');
        });
        this.dom.changeAiSettingsBtn.addEventListener('click', () => {
            const context = this.isCustomAiGame() ? 'custom' : 'standard';
            this.openAiSettings(context);
        });
        this.dom.closeAiSettingsBtn.addEventListener('click', () => {
            this.closeAiSettings();
        });
        this.dom.cancelAiSettingsBtn.addEventListener('click', () => {
            this.closeAiSettings();
        });

        // Custom opponent selection («Своя игра»)
        this.dom.customOpponentBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                const choice = btn.dataset.opponent;
                if (choice !== 'human' && choice !== 'ai') return;

                this.customOpponentDraft = choice;
                this.refreshCustomOpponentButtons();

                if (choice === 'ai') {
                    this.openAiSettings('custom', { returnToCustom: true });
                }
            });
        });

        // AI Side Selection
        this.dom.sideOptionBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.aiSelectedSide = e.currentTarget.dataset.side;
                this.refreshAiSelectionButtons();
            });
        });

        // AI Difficulty Selection
        this.dom.diffOptionBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                this.aiSelectedDiff = e.currentTarget.dataset.diff;
                this.refreshAiSelectionButtons();
            });
        });

        // Start AI Game Button
        this.dom.startAiGameBtn.addEventListener('click', () => {
            if (this.aiModalContext === 'custom') {
                this.startCustomAiGame();
            } else {
                this.startStandardAiGame();
            }
        });

        // Mode Switching: Tutorial Mode
        this.dom.modeTutorialBtn.addEventListener('click', () => {
            this.setActiveModeBtn(this.dom.modeTutorialBtn);
            this.gameMode = 'tutorial';
            this.difficulty = 'easy'; // Tutorial always plays against the beginner bot
            this.dom.aiActiveStatus.style.display = 'none';
            this.dom.tutorialCard.style.display = 'block';
            this.dom.tutorialTipText.textContent = '💡 Вы играете белыми против бота-новичка. Наводите на фигуры для подсветки целей, используйте подсказки и отмену ходов!';
            this.isFlipped = false;
            this.startNewGame();
        });

        // Mode Switching: Custom Game (the click only opens the settings modal)
        this.dom.modeCustomBtn.addEventListener('click', () => this.openCustomSettings());
        this.dom.closeCustomSettingsBtn.addEventListener('click', () => this.closeCustomSettings());
        this.dom.cancelCustomSettingsBtn.addEventListener('click', () => this.closeCustomSettings());
        this.dom.startCustomGameBtn.addEventListener('click', () => this.startCustomGame());

        this.dom.customSuitCheckboxes.forEach(cb => {
            cb.addEventListener('change', () => this.refreshCustomSettings());
        });
        this.dom.customPieceCheckboxes.forEach(cb => {
            cb.addEventListener('change', () => this.refreshCustomSettings());
        });
        this.dom.customBankSlider.addEventListener('input', () => this.refreshCustomSettings());
        if (this.dom.customHiddenBankCheckbox) {
            this.dom.customHiddenBankCheckbox.addEventListener('change', () => this.refreshCustomSettings());
        }

        // Tutorial Modal & Lessons
        this.dom.openTutorialLessonsBtn.addEventListener('click', () => {
            this.tutorialStep = 1;
            this.updateTutorialStepView();
            this.openModal(this.dom.tutorialModal);
        });
        this.dom.closeTutorialBtn.addEventListener('click', () => {
            this.closeModal(this.dom.tutorialModal);
        });
        this.dom.tutorialPrevBtn.addEventListener('click', () => {
            if (this.tutorialStep > 1) {
                this.tutorialStep--;
                this.updateTutorialStepView();
            }
        });
        this.dom.tutorialNextBtn.addEventListener('click', () => {
            if (this.tutorialStep < 4) {
                this.tutorialStep++;
                this.updateTutorialStepView();
            } else {
                this.closeModal(this.dom.tutorialModal);
            }
        });

        // Tutorial In-Game Actions: Hint & Undo
        this.dom.tutorialHintBtn.addEventListener('click', () => {
            this.showTutorialHint();
        });
        this.dom.tutorialUndoBtn.addEventListener('click', () => {
            this.undoMove();
        });
    }

    /**
     * Toggles the floating game menu.
     */
    toggleGameMenu() {
        if (this.dom.gameMenuPanel.classList.contains('open')) {
            this.closeGameMenu(true);
        } else {
            this.openGameMenu();
        }
    }

    openGameMenu() {
        this.dom.gameMenuPanel.classList.add('open');
        this.dom.gameMenuBtn.setAttribute('aria-expanded', 'true');
    }

    closeGameMenu(returnFocus = false) {
        const wasOpen = this.dom.gameMenuPanel.classList.contains('open');
        this.dom.gameMenuPanel.classList.remove('open');
        this.dom.gameMenuBtn.setAttribute('aria-expanded', 'false');
        if (wasOpen && returnFocus) {
            this.dom.gameMenuBtn.focus();
        }
    }

    setActiveModeBtn(activeBtn) {
        this.dom.modeButtons.forEach(b => b.classList.remove('active'));
        if (activeBtn) activeBtn.classList.add('active');
    }

    isCustomAiGame() {
        return this.gameMode === 'custom' && this.customOpponent === 'ai';
    }

    /**
     * Returns the color played by the computer, or null in human-only modes.
     * `customAiSide` is the human player's side, so the AI takes the opposite.
     */
    getAiSide() {
        if (this.gameMode === 'ai-white') return 'black';
        if (this.gameMode === 'ai-black') return 'white';
        if (this.gameMode === 'tutorial') return 'black';
        if (this.isCustomAiGame()) {
            return this.customAiSide === 'white' ? 'black' : 'white';
        }
        return null;
    }

    refreshCustomOpponentButtons() {
        this.dom.customOpponentBtns.forEach(btn => {
            btn.classList.toggle(
                'active',
                btn.dataset.opponent === this.customOpponentDraft
            );
        });
    }

    refreshAiSelectionButtons() {
        this.dom.sideOptionBtns.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.side === this.aiSelectedSide);
        });
        this.dom.diffOptionBtns.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.diff === this.aiSelectedDiff);
        });
    }

    /**
     * The AI selection of the current game (M20/C4). `aiSelectedSide`/
     * `aiSelectedDiff` are only a draft; cancelling the dialog restores them
     * from this committed state.
     */
    committedAiSelection() {
        if (this.aiModalContext === 'custom') {
            return {
                side: this.isCustomAiGame()
                    ? (this.aiSidePreference || this.customAiSide)
                    : this.customAiSide,
                diff: this.customAiDifficulty
            };
        }
        return {
            side: this.aiSidePreference || 'white',
            diff: this.difficulty
        };
    }

    restoreAiSelectionFromCommitted() {
        const committed = this.committedAiSelection();
        this.aiSelectedSide = committed.side;
        this.aiSelectedDiff = committed.diff;
        this.refreshAiSelectionButtons();
    }

    getDifficultyLabel(diff = this.difficulty) {
        const names = {
            easy: 'Новичок',
            medium: 'Гроссмейстер',
            hard: 'Аналитик'
        };
        return names[diff] || names.medium;
    }

    updateCustomAiStatusTag() {
        if (!this.isCustomAiGame()) return;
        const sideName = this.customAiSide === 'white' ? 'Белые' : 'Чёрные';
        this.dom.aiStatusTag.textContent =
            `🤖 ИИ: ${this.getDifficultyLabel(this.customAiDifficulty)} (вы: ${sideName})`;
    }

    openAiSettings(context = 'standard', options = {}) {
        this.aiModalContext = context;
        this.aiModalReturnToCustom = Boolean(options.returnToCustom);

        // Reinitialize the draft from the committed selection on every open
        // (M20/C4). A previously cancelled choice must not leak into the next
        // dialog or the next game.
        const committed = this.committedAiSelection();
        this.aiSelectedSide = committed.side;
        this.aiSelectedDiff = committed.diff;

        this.refreshAiSelectionButtons();
        this.openModal(this.dom.aiSettingsModal);
    }

    closeAiSettings() {
        const returnToCustom = this.aiModalContext === 'custom' &&
            this.aiModalReturnToCustom;

        // Cancelling rolls the draft back to the committed selection (M20/C4).
        // Restore before resetting the context: the committed state depends on
        // whether the dialog was opened for the standard or custom game.
        this.restoreAiSelectionFromCommitted();

        this.aiModalContext = 'standard';
        this.aiModalReturnToCustom = false;

        this.closeModal(this.dom.aiSettingsModal);

        if (returnToCustom) {
            // Cancelling the AI settings discards the AI choice but keeps the
            // custom configuration draft untouched. The custom modal stayed
            // open the whole time; make sure it is still visible.
            this.customOpponentDraft = 'human';
            this.refreshCustomOpponentButtons();
            if (!this.isModalOpen(this.dom.customSettingsModal)) {
                this.openModal(this.dom.customSettingsModal);
            }
        }
    }

    resolveSide(side) {
        return side === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : side;
    }

    applyStandardAiSide(side) {
        this.gameMode = side === 'white' ? 'ai-white' : 'ai-black';
        this.isFlipped = side === 'black';
        const sideName = side === 'white' ? 'Белые' : 'Чёрные';
        this.dom.aiStatusTag.textContent =
            `🤖 ИИ: ${this.getDifficultyLabel(this.difficulty)} (вы: ${sideName})`;
    }

    startStandardAiGame() {
        this.closeModal(this.dom.aiSettingsModal, { returnFocus: false });
        this.aiModalContext = 'standard';
        this.aiModalReturnToCustom = false;
        this.setActiveModeBtn(this.dom.modeAiBtn);
        this.difficulty = this.aiSelectedDiff;

        this.aiSidePreference = this.aiSelectedSide;
        this.applyStandardAiSide(this.resolveSide(this.aiSelectedSide));

        this.dom.aiActiveStatus.style.display = 'flex';
        this.dom.tutorialCard.style.display = 'none';

        this.startNewGame();
    }

    startCustomAiGame() {
        let config;
        try {
            // Launching from «Своя игра» uses its current draft. Restarting
            // from the in-game AI settings button must ignore a cancelled
            // draft and reuse the last successfully applied configuration.
            const source = this.aiModalReturnToCustom
                ? this.getCustomFormConfig()
                : (this.customGameConfig || this.getCustomFormConfig());
            config = validateGameConfig(source);
        } catch (err) {
            this.returnToCustomSettings(err.message);
            return;
        }

        const result = this.startNewGame(config, {
            opponent: 'ai',
            aiSide: this.resolveSide(this.aiSelectedSide),
            aiSidePreference: this.aiSelectedSide,
            aiDifficulty: this.aiSelectedDiff
        });

        if (!result || !result.ok) {
            const message = result && result.error && result.error.message
                ? result.error.message
                : 'Не удалось начать игру с выбранными настройками.';
            this.returnToCustomSettings(message);
            return;
        }

        this.closeModal(this.dom.aiSettingsModal, { returnFocus: false });
        this.closeModal(this.dom.customSettingsModal, { returnFocus: false });
        this.aiModalContext = 'standard';
        this.aiModalReturnToCustom = false;
    }

    /**
     * «Новая игра» и «Играть снова»: та же партия, но жребий — заново.
     * Явно выбранная сторона сохраняется, туториал и хотсит не затрагиваются.
     */
    restartGame() {
        const standardAi = this.gameMode === 'ai-white' || this.gameMode === 'ai-black';
        const customAi = this.isCustomAiGame();
        if (this.aiSidePreference === 'random' && (standardAi || customAi)) {
            const side = this.resolveSide('random');
            if (standardAi) {
                this.applyStandardAiSide(side);
            } else {
                // isFlipped и тег обновит startNewGame().
                this.customAiSide = side;
            }
        }
        this.startNewGame();
    }

    returnToCustomSettings(message) {
        this.closeModal(this.dom.aiSettingsModal);
        this.aiModalContext = 'standard';
        this.aiModalReturnToCustom = false;
        this.dom.customSettingsError.textContent = message;
        this.refreshCustomOpponentButtons(); // keep «Против ИИ» selected
        if (!this.isModalOpen(this.dom.customSettingsModal)) {
            this.openModal(this.dom.customSettingsModal);
        }
    }

    /**
     * Opens the custom game settings. The form shows the last successfully
     * applied configuration, or the full standard deck on first launch.
     */
    openCustomSettings() {
        this.customOpponentDraft = this.customOpponent;
        this.refreshCustomOpponentButtons();

        const config = this.customGameConfig || getDefaultGameConfig();
        const normalized = normalizeGameConfig(config);
        const suitSet = new Set(normalized.suits);
        const pieceSet = new Set(normalized.pieces);

        this.dom.customSuitCheckboxes.forEach(cb => {
            cb.checked = suitSet.has(cb.value);
        });
        this.dom.customPieceCheckboxes.forEach(cb => {
            cb.checked = pieceSet.has(cb.value);
        });

        const maxBank = getMaxBankSize(normalized);
        this.dom.customBankSlider.max = String(maxBank);
        this.dom.customBankSlider.value = String(Math.min(Math.max(normalized.bankSize, 0), maxBank));
        if (this.dom.customHiddenBankCheckbox) {
            this.dom.customHiddenBankCheckbox.checked = normalized.hiddenBank === true;
        }
        this.dom.customSettingsError.textContent = '';
        this.refreshCustomSettings();
        this.openModal(this.dom.customSettingsModal);
    }

    /**
     * Closes the modal and discards the draft: nothing is applied until the
     * game starts successfully.
     */
    closeCustomSettings() {
        this.closeModal(this.dom.customSettingsModal);
    }

    getCustomFormConfig() {
        return {
            suits: Array.from(this.dom.customSuitCheckboxes)
                .filter(cb => cb.checked)
                .map(cb => cb.value),
            pieces: Array.from(this.dom.customPieceCheckboxes)
                .filter(cb => cb.checked)
                .map(cb => cb.value),
            bankSize: Number(this.dom.customBankSlider.value),
            hiddenBank: !!(this.dom.customHiddenBankCheckbox && this.dom.customHiddenBankCheckbox.checked)
        };
    }

    /**
     * Recalculates the bank limit and the summary from the current draft.
     */
    refreshCustomSettings() {
        const config = this.getCustomFormConfig();
        const total = getDeckCardCount(config);
        const maxBank = getMaxBankSize(config);
        const slider = this.dom.customBankSlider;

        slider.max = String(maxBank);
        let bankSize = Number(slider.value);
        if (!Number.isFinite(bankSize)) bankSize = 0;
        bankSize = Math.trunc(bankSize);
        if (bankSize < 0) bankSize = 0;
        if (bankSize > maxBank) bankSize = maxBank;
        slider.value = String(bankSize);

        const unused = Math.max(0, total - 2 * STARTING_HAND_SIZE - bankSize);
        const shortfall = getStartingDealShortfall(config);

        this.dom.customBankValue.textContent = String(bankSize);
        this.dom.customBankMaxLabel.textContent = String(maxBank);
        this.dom.customSummaryTotal.textContent = String(total);
        this.dom.customSummaryBank.textContent = String(bankSize);
        this.dom.customSummaryUnused.textContent = String(unused);

        if (this.dom.customSummaryTopUpRow) {
            this.dom.customSummaryTopUpRow.style.display = shortfall > 0 ? '' : 'none';
        }
        if (this.dom.customSummaryTopUp) {
            this.dom.customSummaryTopUp.textContent = String(shortfall);
        }
        if (this.dom.customTopUpHint) {
            this.dom.customTopUpHint.style.display = shortfall > 0 ? '' : 'none';
        }

        // A previous error no longer applies after the user edits the form.
        if (this.dom.customSettingsError.textContent) {
            this.dom.customSettingsError.textContent = '';
        }
    }

    /**
     * Validates the draft and only then starts a new game. On failure the
     * modal stays open with an explanation and the current game is untouched.
     */
    startCustomGame() {
        if (this.customOpponentDraft === 'ai') {
            this.openAiSettings('custom', { returnToCustom: true });
            return;
        }

        let config;
        try {
            config = validateGameConfig(this.getCustomFormConfig());
        } catch (err) {
            this.dom.customSettingsError.textContent = err.message;
            return;
        }

        const result = this.startNewGame(config, { opponent: 'human' });
        if (!result || !result.ok) {
            const message = result && result.error && result.error.message
                ? result.error.message
                : 'Не удалось начать игру с выбранными настройками.';
            this.dom.customSettingsError.textContent = message;
            return;
        }

        this.closeCustomSettings();
    }

    /**
     * Accepting the empty-bank suit offer ends the game in an agreed draw.
     */
    acceptSuitDrawOffer() {
        if (!this.engine.pendingSuitOffer) return;
        this.closeModal(this.dom.suitDrawModal, { returnFocus: false });
        this.engine.status = 'stalemate';
        this.engine.winner = 'draw';
        this.engine.drawReason = 'suits_agreement';
        this.engine.pendingSuitOffer = false;
        this.engine.suitsResolved = true;
        this.renderAll();
        this.showVictoryModal(
            'Ничья!',
            'Партия завершена ничьей: у игроков фигуры разных мастей, а банк закончился.'
        );
    }

    /**
     * Declining the offer drops all suits and continues the game.
     */
    declineSuitDrawOffer() {
        if (!this.engine.pendingSuitOffer) return;
        this.closeModal(this.dom.suitDrawModal, { returnFocus: false });
        this.engine.resetSuits();
        this.engine.suitsResolved = true;
        this.engine.pendingSuitOffer = false;
        // The suitless position is new, so its first occurrence must be counted
        this.engine.recordCurrentPosition();
        this.selectedSquare = null;
        this.legalMoves = [];
        this.renderAll();
        this.showToast('Масти сброшены');
        this.checkTriggerAI();
    }

    /**
     * Shows a short non-blocking notification over the board.
     */
    showToast(message) {
        if (!this.dom.gameToast) return;
        if (this.toastTimer) {
            clearTimeout(this.toastTimer);
            this.toastTimer = null;
        }
        this.dom.gameToast.textContent = message;
        this.dom.gameToast.classList.add('visible');
        this.toastTimer = setTimeout(() => {
            this.dom.gameToast.classList.remove('visible');
            this.toastTimer = null;
        }, 3000);
    }

    hideToast() {
        if (this.toastTimer) {
            clearTimeout(this.toastTimer);
            this.toastTimer = null;
        }
        if (this.dom.gameToast) {
            this.dom.gameToast.classList.remove('visible');
            this.dom.gameToast.textContent = '';
        }
    }

    updateTutorialStepView() {
        this.dom.tutorialSteps.forEach((stepEl, idx) => {
            stepEl.classList.toggle('active', (idx + 1) === this.tutorialStep);
        });

        const dots = this.dom.tutorialStepDots.querySelectorAll('.dot');
        dots.forEach((d, idx) => {
            d.classList.toggle('active', (idx + 1) === this.tutorialStep);
        });

        this.dom.tutorialPrevBtn.disabled = (this.tutorialStep === 1);
        this.dom.tutorialNextBtn.textContent = (this.tutorialStep === 4) ? 'Понятно, играть!' : 'Далее →';
    }

    async showTutorialHint() {
        if (this.isAiThinking) return;
        this.isAiThinking = true;
        const gameToken = this.gameToken;

        let bestMove = null;
        let hintError = null;
        try {
            bestMove = await this.ai.findBestMove(this.engine.turn, 'hard', {
                bankVisible: !isBankHidden(this.engine)
            });
        } catch (err) {
            hintError = err;
            console.error('[AI] tutorial hint failed:', err);
        } finally {
            // Only release the flag if this game session is still the active one
            if (this.gameToken === gameToken) {
                this.isAiThinking = false;
            }
        }

        // A "New Game" (or mode switch) happened while the AI was calculating: discard the result
        if (this.gameToken !== gameToken) return;

        if (hintError) {
            this.hintSquares = null;
            this.dom.tutorialTipText.textContent = 'Не удалось получить подсказку. Попробуйте ещё раз.';
            this.renderBoard();
            return;
        }

        if (!bestMove) {
            this.dom.tutorialTipText.textContent = 'Нет доступных ходов.';
            return;
        }

        this.hintSquares = { from: bestMove.from, to: bestMove.to };
        this.renderBoard();

        const p = this.engine.board.getPiece(bestMove.from.r, bestMove.from.c);
        if (!p) {
            // The piece disappeared (e.g. the position was replaced): drop the stale hint
            this.hintSquares = null;
            this.renderBoard();
            return;
        }
        const fromNot = Board.toNotation(bestMove.from.r, bestMove.from.c);
        const toNot = Board.toNotation(bestMove.to.r, bestMove.to.c);
        const suitName = p.suit ? SUITS[p.suit].name : 'без масти';
        const cap = this.engine.board.getPiece(bestMove.to.r, bestMove.to.c);

        if (cap) {
            this.dom.tutorialTipText.textContent = `💡 Подсказка: ${PIECE_NAMES[p.type]} (${suitName}) с ${fromNot} может срубить фигуру на ${toNot}!`;
        } else {
            this.dom.tutorialTipText.textContent = `💡 Подсказка: рекомендуем ход ${PIECE_NAMES[p.type]} (${suitName}) с ${fromNot} на ${toNot}.`;
        }
        sounds.check();
    }

    undoMove() {
        if (this.isAiThinking) return;
        // A review session is tied to the finished game; undo invalidates it.
        if (this.review) this.review.dispose();
        this.hintSquares = null;

        // Undo always dismisses open game-over offers; the restored snapshot
        // also brings back the pending/suits flags from before the move.
        this.closeModal(this.dom.suitDrawModal, { returnFocus: false });
        this.closeModal(this.dom.victoryModal, { returnFocus: false });
        this.closeModal(this.dom.drawOfferModal, { returnFocus: false });

        const success = this.engine.undoMove();
        if (!success) {
            if (this.gameMode === 'tutorial') {
                this.dom.tutorialTipText.textContent = 'Вы в начале партии, ходов для отмены нет.';
            }
            return;
        }

        // If playing against AI, undo once more if we landed on AI's turn
        if (this.isVersusBot() && this.isAiTurn()) {
            this.engine.undoMove();
        }

        this.selectedSquare = null;
        this.legalMoves = [];
        this.renderAll();
        this.rebuildHistoryTable();
        sounds.move();

        if (this.gameMode === 'tutorial') {
            this.dom.tutorialTipText.textContent = '↩ Ход успешно отменён! Вы можете попробовать другой вариант.';
        }

        // If after undo it is AI's turn, trigger AI
        if (this.isAiTurn()) {
            this.checkTriggerAI();
        }
    }

    isVersusBot() {
        return this.gameMode === 'ai-white' ||
               this.gameMode === 'ai-black' ||
               this.gameMode === 'tutorial' ||
               this.isCustomAiGame();
    }

    isAiTurn() {
        if (this.gameMode === 'custom') {
            return this.isCustomAiGame() &&
                   this.engine.turn !== this.customAiSide;
        }

        return (this.gameMode === 'ai-white' && this.engine.turn === 'black') ||
               (this.gameMode === 'ai-black' && this.engine.turn === 'white') ||
               (this.gameMode === 'tutorial' && this.engine.turn === 'black');
    }

    rebuildHistoryTable() {
        this.dom.historyTableBody.innerHTML = '';
        for (let i = 0; i < this.engine.moveHistory.length; i++) {
            const move = this.engine.moveHistory[i];
            const moveNum = Math.floor(i / 2) + 1;
            const isWhite = (i % 2 === 0);

            if (isWhite) {
                const tr = document.createElement('tr');
                // Real buttons: the cells are a review entry point, so they
                // must be reachable with Tab and activated by Enter/Space.
                tr.innerHTML = `
                    <td><button type="button" class="history-ply" data-ply="${i + 1}" aria-label="Разобрать позицию после хода ${i + 1}">${moveNum}.</button></td>
                    <td><button type="button" class="history-ply" data-ply="${i + 1}" aria-label="Разобрать: ${move.notation}"><strong>${move.notation}</strong></button></td>
                    <td><button type="button" class="history-ply" id="move-${moveNum}-black" disabled aria-label="Ход чёрных ещё не сделан">-</button></td>
                `;
                // Rebuild in reverse chronological order as well.
                this.dom.historyTableBody.prepend(tr);
            } else {
                const blackBtn = document.getElementById(`move-${moveNum}-black`);
                if (blackBtn) {
                    blackBtn.innerHTML = `<strong>${move.notation}</strong>`;
                    blackBtn.disabled = false;
                    if (typeof blackBtn.setAttribute === 'function') {
                        blackBtn.setAttribute('data-ply', String(i + 1));
                        blackBtn.setAttribute('aria-label', `Разобрать: ${move.notation}`);
                    }
                }
            }
        }

        const container = document.querySelector('.history-table-container');
        if (container) {
            container.scrollTop = 0;
        }
    }

    /**
     * Starts a new game.
     *
     * An explicit custom configuration is validated and dealt inside the engine
     * before any UI state is touched, so a failed configuration cannot disturb
     * the current game. Without an explicit configuration the standard deck is
     * used, except that an active custom game reuses its saved settings.
     */
    startNewGame(config = undefined, customOptions = null) {
        const explicitCustom = config !== undefined && config !== null;
        const effectiveConfig = explicitCustom
            ? config
            : (this.gameMode === 'custom' ? this.customGameConfig : null);

        let appliedConfig = null;
        try {
            this.engine.startNewGame(null, effectiveConfig);
            if (effectiveConfig) {
                appliedConfig = normalizeGameConfig(effectiveConfig);
            }
        } catch (err) {
            // A failed start leaves the previous game untouched, so the review
            // session must stay alive too (M21/A1).
            return { ok: false, error: err };
        }

        // Only a successful engine start may end the review session.
        if (this.review) this.review.dispose();

        if (appliedConfig) {
            const opponent = (customOptions && customOptions.opponent)
                ? customOptions.opponent
                : this.customOpponent;

            this.customGameConfig = appliedConfig;
            this.gameMode = 'custom';
            this.customOpponent = opponent;

            if (opponent === 'ai') {
                // Remember the raw choice so a rematch can re-roll «Случайно».
                if (customOptions && customOptions.aiSidePreference) {
                    this.aiSidePreference = customOptions.aiSidePreference;
                } else if (customOptions && customOptions.aiSide) {
                    this.aiSidePreference = customOptions.aiSide;
                }

                // customAiSide is the human player's side, so the AI takes the
                // opposite color and the board is flipped when the human is black.
                let aiSide = (customOptions && customOptions.aiSide)
                    ? customOptions.aiSide
                    : this.customAiSide;
                if (aiSide === 'random') {
                    aiSide = Math.random() < 0.5 ? 'white' : 'black';
                }
                this.customAiSide = aiSide;

                if (customOptions && customOptions.aiDifficulty) {
                    this.customAiDifficulty = customOptions.aiDifficulty;
                }
                this.difficulty = this.customAiDifficulty;

                this.updateCustomAiStatusTag();
                this.dom.aiActiveStatus.style.display = 'flex';
                this.isFlipped = aiSide === 'black';
            } else {
                this.dom.aiActiveStatus.style.display = 'none';
                this.isFlipped = false;
            }

            this.setActiveModeBtn(this.dom.modeCustomBtn);
            this.dom.tutorialCard.style.display = 'none';
        }

        if (this.aiTimer) {
            clearTimeout(this.aiTimer);
            this.aiTimer = null;
        }
        this.gameToken++;
        this.isAiThinking = false;

        this.selectedSquare = null;
        this.legalMoves = [];
        this.hintSquares = null;
        this.animatedPieceIds.clear();
        this.dom.historyTableBody.innerHTML = '';
        const historyContainer = document.querySelector('.history-table-container');
        if (historyContainer) {
            historyContainer.scrollTop = 0;
        }
        // A new deal cannot leave a dialog from the previous game on screen.
        [
            this.dom.rulesModal,
            this.dom.aiSettingsModal,
            this.dom.customSettingsModal,
            this.dom.tutorialModal,
            this.dom.promotionModal,
            this.dom.victoryModal,
            this.dom.drawOfferModal,
            this.dom.suitDrawModal
        ].forEach(modal => this.closeModal(modal, { returnFocus: false }));
        this.hideToast();

        this.renderAll();
        sounds.spawn();

        this.checkTriggerAI();

        return { ok: true, config: appliedConfig };
    }

    toggleFlipBoard() {
        this.isFlipped = !this.isFlipped;
        // In review mode render the selected snapshot, not the live engine.
        if (this.reviewMode && this.review) {
            this.review.renderCurrent();
        } else {
            this.renderAll();
        }
    }

    /**
     * Re-renders the entire UI state.
     *
     * `state` defaults to the live engine; the review screen passes a compact
     * snapshot instead, so one board renderer serves both modes.
     */
    renderAll(state = null) {
        const view = state || this.engine;
        this.renderBoard(view);
        this.renderPlayerPanels(view);
        this.renderDeck(view);
    }

    renderBoard(state = this.engine) {
        const engine = state;
        this.dom.board.innerHTML = '';
        this.renderCoordinates();

        const rows = this.isFlipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
        const cols = this.isFlipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

        const kingInCheck = !engine.drawReason &&
            (engine.status === 'check' || engine.status === 'checkmate');
        // NOTE: 'repetition', 'stalemate' and agreed draws are game-over conditions, never a check,
        // so the king is not highlighted for them.

        const inCheckKingPos = kingInCheck ? engine.board.findKing(engine.turn) : null;

        for (const r of rows) {
            for (const c of cols) {
                const square = document.createElement('div');
                const isLight = (r + c) % 2 === 0;
                square.className = `square ${isLight ? 'light' : 'dark'}`;
                square.dataset.row = r;
                square.dataset.col = c;

                // Highlights
                if (this.selectedSquare && this.selectedSquare.r === r && this.selectedSquare.c === c) {
                    square.classList.add('selected');
                }

                if (engine.lastMove) {
                    if (engine.lastMove.from.r === r && engine.lastMove.from.c === c) {
                        square.classList.add('last-move-from');
                    }
                    if (engine.lastMove.to.r === r && engine.lastMove.to.c === c) {
                        square.classList.add('last-move-to');
                    }
                }

                if (inCheckKingPos && inCheckKingPos.r === r && inCheckKingPos.c === c) {
                    square.classList.add('in-check');
                }

                // Review marks (§17.12): the played move is green, the best
                // move is an amber dashed frame. The board never mutates.
                if (engine.reviewMarks) {
                    const marks = engine.reviewMarks;
                    const on = (squareMark, r0, c0) => squareMark &&
                        squareMark.r === r0 && squareMark.c === c0;
                    if (marks.played) {
                        const { from, to } = marks.played;
                        if (on(from, r, c)) square.classList.add('review-played-from');
                        if (on(to, r, c)) square.classList.add('review-played-to');
                    }
                    if (marks.best) {
                        const { from, to } = marks.best;
                        if (on(from, r, c)) square.classList.add('review-best-from');
                        if (on(to, r, c)) square.classList.add('review-best-to');
                    }
                }

                // Hint Highlights
                if (this.hintSquares) {
                    if (this.hintSquares.from.r === r && this.hintSquares.from.c === c) {
                        square.classList.add('hint-from-square');
                    }
                    if (this.hintSquares.to.r === r && this.hintSquares.to.c === c) {
                        square.classList.add('hint-to-square');
                    }
                }

                // Legal move markers
                const legalMove = this.legalMoves.find(m => m.r === r && m.c === c);
                if (legalMove) {
                    if (legalMove.isCapture) {
                        const capInd = document.createElement('div');
                        capInd.className = 'capture-indicator';
                        square.appendChild(capInd);
                    } else {
                        const dot = document.createElement('div');
                        dot.className = 'move-indicator';
                        square.appendChild(dot);
                    }
                }

                // Render piece if present
                const piece = engine.board.getPiece(r, c);
                if (piece) {
                    const pieceEl = renderPieceElement(piece);

                    // Check if piece just spawned and hasn't played spawn animation yet
                    const spawnEvents = engine.spawnEvents || [];
                    const wasSpawned = spawnEvents.some(s => s.r === r && s.c === c);
                    if (wasSpawned && !this.animatedPieceIds.has(piece.id)) {
                        pieceEl.classList.add('just-spawned');
                        this.animatedPieceIds.add(piece.id);
                    }

                    square.appendChild(pieceEl);
                }

                // Click event
                square.addEventListener('click', () => this.handleSquareClick(r, c));

                // Hover target vision in Tutorial Mode
                if (this.gameMode === 'tutorial') {
                    square.addEventListener('mouseenter', () => {
                        const p = engine.board.getPiece(r, c);
                        if (p && p.color === engine.turn) {
                            this.highlightSuitTargets(p);
                        }
                    });
                    square.addEventListener('mouseleave', () => {
                        this.clearSuitTargets();
                    });
                }

                this.dom.board.appendChild(square);
            }
        }
    }

    highlightSuitTargets(piece) {
        this.clearSuitTargets();
        const opponentColor = piece.color === 'white' ? 'black' : 'white';
        const squares = this.dom.board.querySelectorAll('.square');
        squares.forEach(sq => {
            const sqR = parseInt(sq.dataset.row);
            const sqC = parseInt(sq.dataset.col);
            const targetPiece = this.engine.board.getPiece(sqR, sqC);
            if (targetPiece && targetPiece.color === opponentColor) {
                // A suitless piece (after the suit reset) can capture any enemy piece,
                // so every enemy piece is highlighted.
                if (piece.type === 'K' || !piece.suit || targetPiece.type === 'K' ||
                    (targetPiece.suit === piece.suit)) {
                    sq.classList.add('suit-target-match');
                }
            }
        });
    }

    clearSuitTargets() {
        const highlighted = this.dom.board.querySelectorAll('.square.suit-target-match');
        highlighted.forEach(sq => sq.classList.remove('suit-target-match'));
    }

    renderCoordinates() {
        const ranks = this.isFlipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
        const files = this.isFlipped ? ['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'] : ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

        if (this.dom.ranksLeft) {
            this.dom.ranksLeft.innerHTML = ranks.map(r => `<span>${r}</span>`).join('');
        }
        if (this.dom.ranksRight) {
            this.dom.ranksRight.innerHTML = ranks.map(r => `<span>${r}</span>`).join('');
        }
        if (this.dom.filesTop) {
            this.dom.filesTop.innerHTML = files.map(f => `<span>${f}</span>`).join('');
        }
        if (this.dom.filesBottom) {
            this.dom.filesBottom.innerHTML = files.map(f => `<span>${f}</span>`).join('');
        }
    }

    handleSquareClick(r, c) {
        // The review board is read-only: navigation lives in the dock.
        if (this.reviewMode) return;
        if (this.isAiThinking) return;
        if (this.engine.pendingSuitOffer) return;
        if (this.engine.isGameOver()) return;

        // Check if it's user's turn in AI mode
        if (this.isAiTurn()) return;

        const clickedPiece = this.engine.board.getPiece(r, c);

        // Case 1: Square is a legal move target for currently selected piece
        if (this.selectedSquare) {
            const isTarget = this.legalMoves.some(m => m.r === r && m.c === c);
            if (isTarget) {
                const fromR = this.selectedSquare.r;
                const fromC = this.selectedSquare.c;
                const movingPiece = this.engine.board.getPiece(fromR, fromC);

                // Check for Pawn Promotion
                const isPromo = movingPiece && movingPiece.type === 'P' && (
                    (movingPiece.color === 'white' && r === 0) ||
                    (movingPiece.color === 'black' && r === 7)
                );

                if (isPromo) {
                    this.selectedSquare = null;
                    this.legalMoves = [];
                    this.renderBoard();
                    this.showPromotionModal(movingPiece.color, (choice) => {
                        this.executeMove(fromR, fromC, r, c, choice);
                    });
                    return;
                }

                this.executeMove(fromR, fromC, r, c);
                return;
            }
        }

        // Case 2: Clicked on a piece belonging to current turn
        if (clickedPiece && clickedPiece.color === this.engine.turn) {
            if (this.selectedSquare && this.selectedSquare.r === r && this.selectedSquare.c === c) {
                // Deselect
                this.selectedSquare = null;
                this.legalMoves = [];
            } else {
                // Select piece and calculate legal moves
                this.selectedSquare = { r, c };
                this.legalMoves = GameRules.getLegalMoves(this.engine.board, r, c);
                sounds.init();
            }
            this.renderBoard();
            return;
        }

        // Case 3: Clicked elsewhere
        this.selectedSquare = null;
        this.legalMoves = [];
        this.renderBoard();
    }

    showPromotionModal(color, onSelect) {
        const grid = this.dom.promotionGrid;
        grid.innerHTML = '';

        const pieceTypes = ['Q', 'R', 'B', 'N'];
        const suitKeys = this.engine.getActiveSuits();
        const suitsReset = this.engine.suitsReset;

        if (this.dom.promotionPrompt) {
            this.dom.promotionPrompt.textContent = suitsReset
                ? 'Выберите новую фигуру (масти сброшены):'
                : 'Выберите новую фигуру и её масть:';
        }

        pieceTypes.forEach(type => {
            if (suitsReset) {
                // After the suit reset only the piece type can be chosen.
                const btn = document.createElement('button');
                btn.className = 'promotion-option-btn';
                btn.title = `${PIECE_NAMES[type]} (без масти)`;
                btn.innerHTML = `
                    <div class="piece-svg">${PIECE_SVGS[color][type]}</div>
                    <div class="suit-badge suit-none"></div>
                `;

                btn.addEventListener('click', () => {
                    this.closeModal(this.dom.promotionModal, { returnFocus: false });
                    sounds.spawn();
                    onSelect({ type, suit: null });
                });

                grid.appendChild(btn);
                return;
            }

            suitKeys.forEach(suit => {
                const btn = document.createElement('button');
                btn.className = 'promotion-option-btn';
                btn.title = `${PIECE_NAMES[type]} (${SUITS[suit].name})`;
                btn.innerHTML = `
                    <div class="piece-svg">${PIECE_SVGS[color][type]}</div>
                    <div class="suit-badge suit-${suit}">${SUITS[suit].symbol}</div>
                `;

                btn.addEventListener('click', () => {
                    this.closeModal(this.dom.promotionModal, { returnFocus: false });
                    sounds.spawn();
                    onSelect({ type, suit });
                });

                grid.appendChild(btn);
            });
        });

        this.openModal(this.dom.promotionModal);
    }

    executeMove(fromR, fromC, toR, toC, promotionChoice = null) {
        this.hintSquares = null;
        this.clearSuitTargets();

        const result = this.engine.makeMove(fromR, fromC, toR, toC, promotionChoice);
        if (!result.success) return;

        this.selectedSquare = null;
        this.legalMoves = [];

        // Play sound effects
        if (result.status === 'checkmate') {
            sounds.victory();
        } else if (result.status === 'check') {
            sounds.check();
        } else if (result.lastMove.captured) {
            sounds.capture();
        } else if (result.lastMove.spawnEvents && result.lastMove.spawnEvents.length > 0) {
            sounds.spawn();
        } else {
            sounds.move();
        }

        this.addHistoryEntry(result.lastMove);
        this.renderAll();

        // Check Victory
        if (result.status === 'checkmate') {
            if (this.gameMode === 'tutorial') {
                if (result.winner === 'white') {
                    this.showVictoryModal('Мат! Вы победили!', 'Вы поставили мат боту-новичку. Отличная работа!');
                } else {
                    this.showVictoryModal('Мат! Победил бот-новичок', 'Бот-новичок поставил мат. Попробуйте ещё раз — подсказка и отмена хода помогут.');
                }
            } else if (this.isCustomAiGame()) {
                const aiSideName = this.customAiSide === 'white' ? 'Чёрные' : 'Белые';

                if (result.winner === this.customAiSide) {
                    this.showVictoryModal(
                        'Мат! Вы победили!',
                        `Вы поставили мат компьютеру (${this.customAiSide === 'white' ? 'Белые' : 'Чёрные'}).`
                    );
                } else {
                    this.showVictoryModal(
                        'Мат! Победил компьютер',
                        `Компьютер (${aiSideName}) поставил мат.`
                    );
                }
            } else {
                const winnerName = result.winner === 'white' ? 'Белых' : 'Чёрных';
                this.showVictoryModal(`Мат! Победа ${winnerName}`, `Игрок (${winnerName}) поставил мат сопернику.`);
            }
            return;
        } else if (result.status === 'stalemate') {
            this.showVictoryModal(`Пат! Ничья`, `У игрока нет доступных ходов, но король не под шахом.`);
            return;
        }

        // Empty-bank suit draw offer: the game is paused until the player chooses.
        if (result.suitDrawOffer) {
            this.openModal(this.dom.suitDrawModal);
            return;
        }

        // Threefold Repetition Check. The engine only records an unresolved
        // repetition and blocks further moves; the controller decides below.
        if (result.threefold) {
            if (this.engine.pendingRepetition) {
                const aiOpponentMode = this.gameMode === 'ai-white' ||
                                       this.gameMode === 'ai-black' ||
                                       this.isCustomAiGame();

                if (aiOpponentMode) {
                    const aiSide = this.getAiSide();
                    // Dedicated status: it is a loss, but NOT a check/mate
                    // (no "МАТ!" text, no check highlight). AI mode still
                    // scores the repetition as the AI's win (see M3).
                    this.engine.resolveRepetition(true);
                    this.engine.winner = aiSide;
                    this.renderAll();
                    sounds.check();
                    this.showVictoryModal('Поражение игроку!', 'Зафиксировано троекратное повторение позиции. При игре против ИИ засчитано поражение игроку.');
                    return;
                }

                this.openModal(this.dom.drawOfferModal);
                return;
            }
            // The offer was already declined in this game: keep playing silently.
        }

        // Trigger AI if necessary
        this.checkTriggerAI();
    }

    checkTriggerAI() {
        if (this.aiTimer) {
            clearTimeout(this.aiTimer);
            this.aiTimer = null;
        }

        const isAiTurn = this.isAiTurn();
        if (!isAiTurn || this.engine.isGameOver() ||
            this.engine.pendingSuitOffer || this.engine.pendingRepetition) {
            this.isAiThinking = false;
            return;
        }

        this.isAiThinking = true;
        this.renderPlayerPanels();
        const currentToken = this.gameToken;

        this.aiTimer = setTimeout(async () => {
            this.aiTimer = null;

            // Validate state before making move: token matches, still AI turn,
            // game not over and no paused offer/repetition is pending.
            if (this.gameToken !== currentToken) return;
            if (!this.isAiTurn() || this.engine.isGameOver() ||
                this.engine.pendingSuitOffer || this.engine.pendingRepetition) {
                this.isAiThinking = false;
                this.renderAll();
                return;
            }

            const aiColor = this.engine.turn;
            const movesBefore = this.engine.moveHistory.length;
            let bestMove = null;

            try {
                bestMove = await this.ai.findBestMove(this.engine.turn, this.difficulty, {
                    bankVisible: !isBankHidden(this.engine)
                });
                // Check again after async calculation
                if (this.gameToken !== currentToken) return;
                if (!this.isAiTurn() || this.engine.isGameOver() ||
                    this.engine.pendingSuitOffer || this.engine.pendingRepetition) return;

                if (bestMove) {
                    this.executeMove(bestMove.from.r, bestMove.from.c, bestMove.to.r, bestMove.to.c, bestMove.promotionChoice);
                }
            } catch (err) {
                // A rejected search or a malformed move must not leave the turn
                // with an AI that has no timer. The fallback below always plays
                // an immediately available legal move.
                if (this.gameToken === currentToken) {
                    console.error('[AI] findBestMove/executeMove failed:', err);
                    this.showToast('Компьютер не смог просчитать ход — играет безопасный ход.');
                }
            } finally {
                if (this.gameToken === currentToken) {
                    this.isAiThinking = false;
                    // executeMove() rendered while the "thinking" flag was still set, so the
                    // panels were skipped. Always refresh them afterwards (mate included).
                    this.renderAll();
                }
            }

            if (this.gameToken !== currentToken) return;

            // A silent failure (null, illegal/no-op move, broken move object)
            // does not change the position. Treat any of these as "no progress".
            const progressed = this.engine.moveHistory.length > movesBefore ||
                               this.engine.isGameOver() ||
                               this.engine.pendingSuitOffer ||
                               this.engine.pendingRepetition;

            if (!progressed) {
                let fallback = null;
                try {
                    fallback = GameRules.getAllLegalMoves(this.engine.board, aiColor)[0] || null;
                } catch (err) {
                    console.error('[AI] fallback generation failed:', err);
                }

                if (fallback) {
                    try {
                        this.executeMove(fallback.from.r, fallback.from.c,
                                         fallback.to.r, fallback.to.c,
                                         fallback.promotionChoice);
                    } catch (err) {
                        console.error('[AI] fallback executeMove failed:', err);
                    }
                }
            }

            if (this.gameToken !== currentToken) return;

            // Last resort: if even the immediate legal fallback did not hand the
            // turn back, switch to local play instead of soft-locking the game.
            if (this.isAiTurn() && !this.engine.isGameOver() &&
                !this.engine.pendingSuitOffer && !this.engine.pendingRepetition) {
                this.switchToHotseatAfterAiFailure();
            }
        }, 650);
    }

    /**
     * Last-resort recovery for H2: an AI turn that cannot produce any move
     * hands control back to the user instead of waiting for a timer that no
     * longer exists.
     */
    switchToHotseatAfterAiFailure() {
        this.gameMode = 'hotseat';
        this.customOpponent = 'human';
        this.customOpponentDraft = 'human';
        this.isAiThinking = false;

        this.setActiveModeBtn(this.dom.modeHotseatBtn);
        this.dom.aiActiveStatus.style.display = 'none';
        this.dom.tutorialCard.style.display = 'none';

        this.showToast('Компьютер не смог продолжить — режим на одном устройстве.');
        this.renderAll();
    }

    renderPlayerPanels(state = this.engine) {
        const topColor = this.isFlipped ? 'white' : 'black';
        const bottomColor = this.isFlipped ? 'black' : 'white';

        // Top Player
        this.renderPlayerPanel(
            topColor,
            this.dom.topPlayerCard,
            this.dom.topPlayerAvatar,
            this.dom.topPlayerName,
            this.dom.topPlayerStatus,
            this.dom.topReserveCount,
            this.dom.topReserveSlots,
            this.dom.topCapturesList,
            state
        );

        // Bottom Player
        this.renderPlayerPanel(
            bottomColor,
            this.dom.bottomPlayerCard,
            this.dom.bottomPlayerAvatar,
            this.dom.bottomPlayerName,
            this.dom.bottomPlayerStatus,
            this.dom.bottomReserveCount,
            this.dom.bottomReserveSlots,
            this.dom.bottomCapturesList,
            state
        );
    }

    renderPlayerPanel(color, cardEl, avatarEl, nameEl, statusEl, reserveCountEl, reserveSlotsEl, capturesListEl, state = this.engine) {
        const engine = state;
        const terminal = isTerminalState(engine);
        const isTurn = engine.turn === color && !terminal;
        cardEl.classList.toggle('active-turn', isTurn);

        const isWhite = color === 'white';
        const aiSide = this.getAiSide();
        const sideName = isWhite ? 'Белые' : 'Чёрные';
        let displayName;

        if (aiSide === color) {
            displayName = `Компьютер (${sideName})`;
        } else if (aiSide) {
            displayName = this.gameMode === 'tutorial'
                ? `Вы (${sideName})`
                : `Игрок (${sideName})`;
        } else {
            displayName = sideName;
        }

        if (avatarEl) {
            avatarEl.className = `player-avatar ${isWhite ? 'white-avatar' : 'black-avatar'}`;
            avatarEl.textContent = isWhite ? '♔' : '♚';
        }

        nameEl.textContent = displayName;

        const isAiSide = aiSide === color;

        const outcome = terminal ? playerOutcome(engine, color) : null;
        if (outcome) {
            statusEl.textContent = outcome.text;
            statusEl.style.color = outcome.color;
        } else if (isTurn) {
            const inCheck = engine.status === 'check';
            if (inCheck) {
                statusEl.textContent = '⚠️ Король под шахом!';
                statusEl.style.color = '#f43f5e';
            } else if (isAiSide) {
                statusEl.textContent = this.isAiThinking ? 'Компьютер думает…' : 'Ход компьютера';
                statusEl.style.color = '#fbbf24';
            } else {
                statusEl.textContent = 'Ваш ход';
                statusEl.style.color = '#fbbf24';
            }
        } else {
            statusEl.textContent = 'Ожидание хода';
            statusEl.style.color = 'var(--text-secondary)';
        }

        const delayedForPlayer = (engine.delayedSpawns || []).filter(d => d.player === color);
        if (delayedForPlayer.length > 0) {
            statusEl.textContent += ` [⏳ ${delayedForPlayer.length} в очереди]`;
        }

        // Reserves
        const reserve = isWhite ? engine.whiteReserve : engine.blackReserve;
        reserveCountEl.textContent = reserve.length;
        reserveSlotsEl.innerHTML = '';

        if (reserve.length === 0) {
            reserveSlotsEl.innerHTML = '<span class="empty-reserve-hint">Пусто</span>';
        } else {
            reserve.forEach(p => {
                const miniCard = document.createElement('div');
                miniCard.className = 'mini-piece-card';
                const badgeHtml = p.suit && SUITS[p.suit]
                    ? `<div class="suit-badge suit-${p.suit}">${SUITS[p.suit].symbol}</div>`
                    : '<div class="suit-badge suit-none"></div>';
                miniCard.innerHTML = `
                    <div class="piece-svg">${PIECE_SVGS[p.color][p.type]}</div>
                    ${badgeHtml}
                `;
                let bishopDesc = '';
                if (p.type === 'B' && p.squareColor) {
                    bishopDesc = p.squareColor === 'light' ? ' (белопольный)' : ' (чернопольный)';
                }
                const suitDesc = p.suit && SUITS[p.suit] ? SUITS[p.suit].name : 'без масти';
                miniCard.title = `${PIECE_NAMES[p.type]}${bishopDesc} (${suitDesc}) в резерве`;
                reserveSlotsEl.appendChild(miniCard);
            });
        }

        // Captures
        const captures = isWhite ? engine.capturedBlack : engine.capturedWhite;
        capturesListEl.innerHTML = '';

        // Map сохраняет порядок вставки — это и есть хронология первого взятия.
        const byType = new Map();
        for (const c of captures) {
            let suits = byType.get(c.type);
            if (!suits) {
                suits = new Map();
                byType.set(c.type, suits);
            }
            const suitKey = c.suit || '';
            suits.set(suitKey, (suits.get(suitKey) || 0) + 1);
        }

        for (const [type, suits] of byType) {
            const chip = document.createElement('span');
            chip.className = 'capture-item';

            const parts = [];
            const titleParts = [];
            for (const [suitKey, count] of suits) {
                const info = suitKey ? SUITS[suitKey] : null;
                titleParts.push(`${info ? info.name : 'без масти'}${count > 1 ? ` ×${count}` : ''}`);
                if (!info) continue; // без масти: пустой span не нужен, всё есть в title

                const counter = count > 1 ? `<span class="capture-count">${count}</span>` : '';
                parts.push(`<span class="capture-suit" style="color:${info.color}">${info.symbol}${counter}</span>`);
            }

            chip.innerHTML = `<strong>${type}</strong>${parts.join('')}`;
            chip.title = `${PIECE_NAMES[type]}: ${titleParts.join(', ')}`;
            capturesListEl.appendChild(chip);
        }
    }

    /**
     * Neutral mini-card markup for the bank preview. It is built from the
     * shared piece SVG and suit dictionaries and never creates a real piece
     * (no id, no player color).
     */
    bankPreviewCardHtml(card, titleText) {
        const suitInfo = card.suit && SUITS[card.suit] ? SUITS[card.suit] : null;
        const badge = suitInfo
            ? `<span class="suit-badge ${suitInfo.badgeClass}" aria-hidden="true">${suitInfo.symbol}</span>`
            : '<span class="suit-badge suit-none" aria-hidden="true"></span>';
        const svg = card.type && PIECE_SVGS.white[card.type]
            ? PIECE_SVGS.white[card.type]
            : '';
        return `<div class="deck-next-card" title="${titleText}">` +
            `<span class="deck-next-piece piece-svg" aria-hidden="true">${svg}</span>` +
            `${badge}</div>`;
    }

    /**
     * Renders the bank widget: the counter and the non-mutating next-card
     * preview for white and black. Works for the live engine and for the raw
     * compact snapshots passed by the review screen.
     */
    renderDeck(state = this.engine) {
        const engine = state || {};
        const deck = Array.isArray(engine.deck) ? engine.deck : [];
        if (this.dom.deckCounter) this.dom.deckCounter.textContent = deck.length;

        const preview = this.dom.deckNext;
        if (!preview) return;

        const paint = (html, label, title) => {
            preview.innerHTML = html;
            this.setAttr(preview, 'role', 'img');
            this.setAttr(preview, 'aria-label', label);
            preview.title = title;
        };

        if (deck.length === 0) {
            paint(
                '<span class="deck-next-state deck-next-empty" aria-hidden="true">пусто</span>',
                'Банк пуст.',
                'Банк пуст'
            );
            return;
        }

        if (isBankHidden(engine)) {
            // No card data may survive in the DOM/attributes in this state.
            paint(
                '<span class="deck-next-state deck-next-hidden" aria-hidden="true">скрыт</span>',
                'Скрытый банк: следующая карта не показывается.',
                'Скрытый банк'
            );
            return;
        }

        const white = peekBankCard(engine, 'white');
        const black = peekBankCard(engine, 'black');
        if (!white || !black) {
            paint(
                '<span class="deck-next-state deck-next-empty" aria-hidden="true">пусто</span>',
                'Банк пуст.',
                'Банк пуст'
            );
            return;
        }

        if (sameBankPreviewCard(white, black)) {
            const description = bankCardLabel(white);
            const label = `Следующая карта банка: ${description}.`;
            const title = `Следующая фигура: ${description}.`;
            paint(
                `<div class="deck-next-single">${this.bankPreviewCardHtml(white, title)}</div>`,
                label,
                title
            );
            return;
        }

        const whiteDescription = bankCardLabel(white);
        const blackDescription = bankCardLabel(black);
        const label = `Следующие карты банка. Для белых: ${whiteDescription}. Для чёрных: ${blackDescription}.`;
        const title = `Следующая фигура: для белых — ${whiteDescription}; для чёрных — ${blackDescription}.`;
        const html =
            '<div class="deck-next-row">' +
                '<div class="deck-next-item">' +
                    '<span class="deck-next-owner" aria-hidden="true">Б</span>' +
                    this.bankPreviewCardHtml(white, `Следующая фигура: ${whiteDescription} — для белых.`) +
                '</div>' +
                '<div class="deck-next-item">' +
                    '<span class="deck-next-owner" aria-hidden="true">Ч</span>' +
                    this.bankPreviewCardHtml(black, `Следующая фигура: ${blackDescription} — для чёрных.`) +
                '</div>' +
            '</div>';
        paint(html, label, title);
    }

    addHistoryEntry(lastMove) {
        const plyIndex = this.engine.moveHistory.length; // 1-based number of the just played half-move
        const moveNum = Math.ceil(plyIndex / 2);
        const isWhite = lastMove.piece.color === 'white';

        if (isWhite) {
            const tr = document.createElement('tr');
            // Buttons: the history doubles as a review entry point (Tab +
            // Enter/Space), matching rebuildHistoryTable().
            tr.innerHTML = `
                <td><button type="button" class="history-ply" data-ply="${plyIndex}" aria-label="Разобрать позицию после хода ${plyIndex}">${moveNum}.</button></td>
                <td><button type="button" class="history-ply" data-ply="${plyIndex}" aria-label="Разобрать: ${lastMove.notation}"><strong>${lastMove.notation}</strong></button></td>
                <td><button type="button" class="history-ply" id="move-${moveNum}-black" disabled aria-label="Ход чёрных ещё не сделан">-</button></td>
            `;
            // Newest move goes first: the history is read top-to-bottom.
            this.dom.historyTableBody.prepend(tr);
        } else {
            const blackBtn = document.getElementById(`move-${moveNum}-black`);
            if (blackBtn) {
                blackBtn.innerHTML = `<strong>${lastMove.notation}</strong>`;
                blackBtn.disabled = false;
                if (typeof blackBtn.setAttribute === 'function') {
                    blackBtn.setAttribute('data-ply', String(plyIndex));
                    blackBtn.setAttribute('aria-label', `Разобрать: ${lastMove.notation}`);
                }
            }
        }

        // The newest move is at the top, so keep the history scrolled there.
        const container = document.querySelector('.history-table-container');
        if (container) {
            container.scrollTop = 0;
        }
    }

    showVictoryModal(title, desc) {
        this.dom.victoryTitle.textContent = title;
        this.dom.victoryDesc.textContent = desc;
        // The review button is meaningful only for a finished, analysable game.
        if (this.dom.viewBoardBtn && this.review) {
            const available = this.review.canOpen() && this.review.hasAnalysablePlies();
            this.dom.viewBoardBtn.hidden = !available;
            this.dom.viewBoardBtn.disabled = !available;
            this.dom.viewBoardBtn.title = available ? '' : 'Нечего разбирать';
        }
        this.openModal(this.dom.victoryModal);
    }
}

// Instantiate and start app
window.addEventListener('DOMContentLoaded', () => {
    window.chessDurakApp = new ChessDurakApp();
});
