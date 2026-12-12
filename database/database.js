const path = require('path');
const initializeDatabase = require('./initializeDatabase');

const databasePath = path.join(__dirname, '..', 'lifequest.db');
const db = initializeDatabase(databasePath);

console.log(`LifeQuest real database connected: ${databasePath}`);

module.exports = db;
