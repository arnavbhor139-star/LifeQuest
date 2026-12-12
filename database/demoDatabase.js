const initializeDatabase = require('./initializeDatabase');
const seedDemoData = require('./seedDemoData');
const getDatabasePath = require('./databasePath');

const databaseFile = getDatabasePath('lifequest-demo.db');
const db = initializeDatabase(databaseFile);
seedDemoData(db);

console.log(`LifeQuest demo database connected (isolated): ${databaseFile}`);

module.exports = db;
module.exports.seedDemoData = seedDemoData;
