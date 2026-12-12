// LifeQuest uses a fixed development player and intentionally has no login
// or password reset flow. This legacy entry point is disabled so accidentally
// running it cannot alter player data or apply a hard-coded password.
console.error('Password reset is disabled: LifeQuest does not implement authentication.');
process.exitCode = 1;
