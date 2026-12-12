const path = require('path');
const initializeDatabase = require('./initializeDatabase');
const seedDemoData = require('./seedDemoData');

const databasePath = path.join(__dirname, '..', 'lifequest-demo.db');
const db = initializeDatabase(databasePath);
seedDemoData(db);

console.log(`LifeQuest demo database connected (isolated): ${databasePath}`);

module.exports = db;
module.exports.seedDemoData = seedDemoData;
