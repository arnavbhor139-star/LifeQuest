const initializeDatabase = require('./initializeDatabase');
const getDatabasePath = require('./databasePath');
const seedDevelopmentPlayer = require('./seedDevelopmentPlayer');

const databaseFile = getDatabasePath('lifequest.db');
const db = initializeDatabase(databaseFile);
seedDevelopmentPlayer(db);

console.log(`LifeQuest real database connected: ${databaseFile}`);

module.exports = db;
