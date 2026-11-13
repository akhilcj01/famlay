-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "usernameKey" TEXT NOT NULL,
    "emoji" TEXT,
    "email" TEXT,
    "passwordHash" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tz" TEXT
);
INSERT INTO "new_User" ("createdAt", "email", "emoji", "id", "isDemo", "passwordHash", "tz", "username", "usernameKey") SELECT "createdAt", "email", "emoji", "id", "isDemo", "passwordHash", "tz", "username", "usernameKey" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE UNIQUE INDEX "User_usernameKey_key" ON "User"("usernameKey");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE TABLE "new_Group" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "emoji" TEXT,
    "iconKey" TEXT NOT NULL DEFAULT 'UsersThree',
    "inviteCode" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Group" ("createdAt", "emoji", "id", "inviteCode", "name") SELECT "createdAt", "emoji", "id", "inviteCode", "name" FROM "Group";
DROP TABLE "Group";
ALTER TABLE "new_Group" RENAME TO "Group";
CREATE UNIQUE INDEX "Group_inviteCode_key" ON "Group"("inviteCode");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- Data: group marks from the legacy emoji (D8). The emoji are matched by code point so this file
-- stays plain ASCII; U+FE0F (variation selector) and surrounding spaces are ignored. Anything else,
-- null or empty keeps the column default, UsersThree.
UPDATE "Group" SET "iconKey" = CASE TRIM(REPLACE("emoji", char(65039), ''))
    WHEN char(127942) THEN 'FlagBanner' -- U+1F3C6 trophy
    WHEN char(9971) THEN 'FlagBanner' -- U+26F3 flag in hole
    WHEN char(128184) THEN 'FlagBanner' -- U+1F4B8 money with wings
    WHEN char(127936) THEN 'Basketball' -- U+1F3C0 basketball
    WHEN char(9917) THEN 'SoccerBall' -- U+26BD soccer ball
    WHEN char(127944) THEN 'Football' -- U+1F3C8 american football
    WHEN char(127918) THEN 'GameController' -- U+1F3AE video game
    WHEN char(127183) THEN 'Cards' -- U+1F0CF joker
    WHEN char(9823) THEN 'DiceFive' -- U+265F chess pawn
    WHEN char(127923) THEN 'DiceFive' -- U+1F3B3 bowling
    WHEN char(127919) THEN 'Target' -- U+1F3AF direct hit
    WHEN char(127955) THEN 'Target' -- U+1F3D3 ping pong
    WHEN char(127867) THEN 'Coffee' -- U+1F37B clinking beer mugs
    WHEN char(128293) THEN 'Lightning' -- U+1F525 fire
    WHEN char(129416) THEN 'UsersThree' -- U+1F988 shark
    WHEN char(128081) THEN 'UsersThree' -- U+1F451 crown
    ELSE 'UsersThree'
  END
WHERE "emoji" IS NOT NULL;

-- Data: nothing renders the emoji columns any more (avatars are monograms, groups use iconKey).
UPDATE "User" SET "emoji" = NULL;
UPDATE "Group" SET "emoji" = NULL;
