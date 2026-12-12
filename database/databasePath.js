const fs = require('fs');
const path = require('path');

function databasePath(filename) {
    const directory = process.env.LIFEQUEST_DATA_DIR
        ? path.resolve(process.env.LIFEQUEST_DATA_DIR)
        : path.join(__dirname, '..');
    fs.mkdirSync(directory, { recursive: true });
    return path.join(directory, filename);
}

module.exports = databasePath;
