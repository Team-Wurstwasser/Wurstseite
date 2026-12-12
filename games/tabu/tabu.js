let deck = [];
let currentCardIndex = 0;
let score = 0;
let timeLeft = 60;
let timerInterval = null;

function shuffle(array) {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function initCategorySelect() {
    const select = document.getElementById('category');
    select.add(new Option(`Alle Wortarten (${cards.length})`, 'all'));
    for (const [key, label] of Object.entries(categories)) {
        const count = cards.filter(c => c.category === key).length;
        select.add(new Option(`${label} (${count})`, key));
    }
}

document.addEventListener('DOMContentLoaded', initCategorySelect);

function startGame() {
    if (timerInterval) clearInterval(timerInterval);

    score = 0;
    timeLeft = 60;
    document.getElementById('score').textContent = score;
    document.getElementById('timer').textContent = timeLeft;

    const selected = document.getElementById('category').value;
    const pool = selected === 'all' ? cards : cards.filter(c => c.category === selected);
    deck = shuffle(pool);
    currentCardIndex = 0;

    document.getElementById('start-screen').classList.add('hidden');
    document.getElementById('game-screen').classList.remove('hidden');
    document.getElementById('controls').classList.remove('hidden');

    showCard();

    timerInterval = setInterval(() => {
        timeLeft--;
        document.getElementById('timer').textContent = timeLeft;
        if (timeLeft <= 0) {
            endGame();
        }
    }, 1000);
}

function showCard() {
    if (currentCardIndex >= deck.length) {
        endGame("Alle Karten gespielt!");
        return;
    }

    const card = deck[currentCardIndex];
    document.getElementById('target-word').textContent = card.word;

    const listEl = document.getElementById('taboo-list');
    listEl.replaceChildren(
        ...card.taboo.map(word => {
            const li = document.createElement('li');
            li.textContent = word;
            return li;
        })
    );
}

function nextCard(isCorrect) {
    if (isCorrect) score++;
    else score--;

    document.getElementById('score').textContent = score;
    currentCardIndex++;
    showCard();
}

function endGame(message = "Zeit abgelaufen!") {
    clearInterval(timerInterval);

    setTimeout(() => {
        alert(`${message}\nDein Endstand: ${score} Punkte!`);

        document.getElementById('game-screen').classList.add('hidden');
        document.getElementById('controls').classList.add('hidden');
        document.getElementById('start-screen').classList.remove('hidden');
    }, 50);
}