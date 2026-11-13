-- AlterTable
ALTER TABLE "User" ALTER COLUMN "emoji" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Group" ADD COLUMN     "iconKey" TEXT NOT NULL DEFAULT 'UsersThree',
ALTER COLUMN "emoji" DROP NOT NULL,
ALTER COLUMN "emoji" DROP DEFAULT;

-- Data: group marks from the legacy emoji (D8). The emoji are matched by code point so this file
-- stays plain ASCII; U+FE0F (variation selector) and surrounding spaces are ignored. Anything else,
-- null or empty keeps the column default, UsersThree.
UPDATE "Group" SET "iconKey" = CASE TRIM(REPLACE("emoji", chr(65039), ''))
    WHEN chr(127942) THEN 'FlagBanner' -- U+1F3C6 trophy
    WHEN chr(9971) THEN 'FlagBanner' -- U+26F3 flag in hole
    WHEN chr(128184) THEN 'FlagBanner' -- U+1F4B8 money with wings
    WHEN chr(127936) THEN 'Basketball' -- U+1F3C0 basketball
    WHEN chr(9917) THEN 'SoccerBall' -- U+26BD soccer ball
    WHEN chr(127944) THEN 'Football' -- U+1F3C8 american football
    WHEN chr(127918) THEN 'GameController' -- U+1F3AE video game
    WHEN chr(127183) THEN 'Cards' -- U+1F0CF joker
    WHEN chr(9823) THEN 'DiceFive' -- U+265F chess pawn
    WHEN chr(127923) THEN 'DiceFive' -- U+1F3B3 bowling
    WHEN chr(127919) THEN 'Target' -- U+1F3AF direct hit
    WHEN chr(127955) THEN 'Target' -- U+1F3D3 ping pong
    WHEN chr(127867) THEN 'Coffee' -- U+1F37B clinking beer mugs
    WHEN chr(128293) THEN 'Lightning' -- U+1F525 fire
    WHEN chr(129416) THEN 'UsersThree' -- U+1F988 shark
    WHEN chr(128081) THEN 'UsersThree' -- U+1F451 crown
    ELSE 'UsersThree'
  END
WHERE "emoji" IS NOT NULL;

-- Data: nothing renders the emoji columns any more (avatars are monograms, groups use iconKey).
UPDATE "User" SET "emoji" = NULL;
UPDATE "Group" SET "emoji" = NULL;
