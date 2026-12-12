const path = require('path');
const express = require('express');

const questRoutes = require('./routes/quests');
const playerRoutes = require('./routes/player');
const achievementRoutes = require('./routes/achievements');
const streakRoutes = require('./routes/streaks');
const statisticsRoutes = require('./routes/statistics');
const demoDatabase = require('./database/demoDatabase');
const { createQuestRouter } = require('./routes/quests');
const { createPlayerRouter } = require('./routes/player');
const { createAchievementRouter } = require('./routes/achievements');
const { createStreakRouter } = require('./routes/streaks');
const { createStatisticsRouter } = require('./routes/statistics');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Middleware
app.disable('x-powered-by');
app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
});
app.use(express.json({ limit: '20kb' }));
// Serve frontend files from the public folder
app.use(express.static(path.join(__dirname, 'public')));

// Connect routes
app.use('/api/quests', questRoutes);
app.use('/api/player', playerRoutes);
app.use('/api/achievements', achievementRoutes);
app.use('/api/streaks', streakRoutes);
app.use('/api/statistics', statisticsRoutes);

// Every demo API router receives the separate lifequest-demo.db connection.
app.use('/api/demo/quests', createQuestRouter({ database: demoDatabase, playerId: 1 }));
app.use('/api/demo/player', createPlayerRouter({ database: demoDatabase, playerId: 1 }));
app.use('/api/demo/achievements', createAchievementRouter({ database: demoDatabase, playerId: 1 }));
app.use('/api/demo/streaks', createStreakRouter({ database: demoDatabase, playerId: 1 }));
app.use('/api/demo/statistics', createStatisticsRouter({ database: demoDatabase, playerId: 1 }));

// Test route
app.get('/ping', (req, res) => {
    res.send('LifeQuest server is responding!');
});

// Home route
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/demo', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use('/api', (req, res) => {
    res.status(404).json({ message: 'API endpoint not found' });
});

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const invalidJson = error instanceof SyntaxError && error.status === 400 && Object.hasOwn(error, 'body');
    const status = invalidJson ? 400 : (Number.isInteger(error.status) ? error.status : 500);
    if (req.path.startsWith('/api/')) {
        return res.status(status).json({ message: invalidJson ? 'Request body must contain valid JSON' : 'Unable to process request' });
    }
    return res.status(status).send(invalidJson ? 'Request body must contain valid JSON' : 'Unable to process request');
});

// Start server
app.listen(PORT, () => {
    console.log(`LifeQuest server running on port ${PORT}`);
});
