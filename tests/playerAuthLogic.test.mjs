// tests/playerAuthLogic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidUuid,
  isProfileVerified,
  canUserEditProfile,
  extractOAuthSuggestedName,
  sanitizeOAuthAvatar,
  resolveLinkedProfile,
  getClaimableProfiles,
  resolveProfileForAccount,
  normalizeOtpCode,
  isValidOtpCode,
  isValidEmail,
  stripOAuthParamsFromUrl,
  buildOAuthRedirectUrl,
} from '../src/utils/playerAuthLogic.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const VALID_SUPABASE_AVATAR =
  'https://ucqglcxhelctptcbivfg.supabase.co/storage/v1/object/public/avatars/eddy-av_1.jpg';

test('isValidUuid and isProfileVerified distinguish verified vs guest profiles', () => {
  assert.equal(isValidUuid(USER_A), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(isValidUuid(null), false);

  assert.equal(isProfileVerified({ id: 1, name: 'Eddy', user_id: USER_A }), true);
  assert.equal(isProfileVerified({ id: 2, name: 'Guest', user_id: null }), false);
  assert.equal(isProfileVerified({ id: 3, name: 'Legacy' }), false);
  assert.equal(isProfileVerified({ id: 4, name: 'Bad', user_id: '12345' }), false);
  assert.equal(isProfileVerified(null), false);
});

test('canUserEditProfile enforces hybrid ownership model (guest, owner, other, admin)', () => {
  const guestProfile = { id: 1, name: 'Guest Rider', user_id: null };
  const verifiedProfileA = { id: 2, name: 'Eddy', user_id: USER_A };

  // Guest profile stays editable by guests and signed-in users
  assert.equal(canUserEditProfile(guestProfile, null, false), true);
  assert.equal(canUserEditProfile(guestProfile, USER_B, false), true);

  // Verified profile A: only owner A or admin may edit
  assert.equal(canUserEditProfile(verifiedProfileA, null, false), false);
  assert.equal(canUserEditProfile(verifiedProfileA, USER_B, false), false);
  assert.equal(canUserEditProfile(verifiedProfileA, USER_A, false), true);
  assert.equal(canUserEditProfile(verifiedProfileA, USER_A.toUpperCase(), false), true);
  assert.equal(canUserEditProfile(verifiedProfileA, USER_B, true), true);
  assert.equal(canUserEditProfile(verifiedProfileA, null, true), true);
});

test('sanitizeOAuthAvatar rejects external Google/OAuth URLs and allows only safe internal URIs', () => {
  assert.equal(
    sanitizeOAuthAvatar('https://lh3.googleusercontent.com/a/ACg8ocL123456=s96-c'),
    null
  );
  assert.equal(
    sanitizeOAuthAvatar('https://avatars.githubusercontent.com/u/12345?v=4'),
    null
  );
  assert.equal(sanitizeOAuthAvatar('https://evil.example/avatar.png'), null);
  assert.equal(sanitizeOAuthAvatar('javascript:alert(1)'), null);
  assert.equal(sanitizeOAuthAvatar(null), null);

  assert.equal(sanitizeOAuthAvatar(VALID_SUPABASE_AVATAR), VALID_SUPABASE_AVATAR);
  assert.equal(
    sanitizeOAuthAvatar('data:image/jpeg;base64,/9j/4AAQSkZJRg=='),
    'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  );
});

test('extractOAuthSuggestedName sanitizes OAuth full_name, falls back cleanly, and ignores avatar_url', () => {
  const googleUser = {
    id: USER_A,
    email: 'eddy.merckx@gmail.com',
    user_metadata: {
      full_name: '  Eddy\u202E\u0007   Merckx  The Cannibal  ',
      avatar_url: 'https://lh3.googleusercontent.com/a/ACg8ocL123456=s96-c',
      picture: 'https://lh3.googleusercontent.com/a/ACg8ocL123456=s96-c',
    },
  };
  const name = extractOAuthSuggestedName(googleUser);
  assert.equal(name, 'Eddy Merckx The Cannibal');
  assert.equal(name.length <= 24, true);

  assert.equal(
    extractOAuthSuggestedName({
      user_metadata: { name: '  Tom Boonen  ' },
      email: 'tom@example.com',
    }),
    'Tom Boonen'
  );
  assert.equal(
    extractOAuthSuggestedName({
      user_metadata: {},
      email: 'michi.flandrien+2026@example.com',
    }),
    'michi flandrien 2026'
  );
  assert.equal(extractOAuthSuggestedName({ user_metadata: {} }), '');
});

test('resolveProfileForAccount and getClaimableProfiles resolve linked vs claimable profiles without copying OAuth avatar', () => {
  const profiles = [
    { id: 1, name: 'Wout', normalized_name: 'wout', user_id: USER_B, avatar_url: null },
    { id: 2, name: 'Mathieu', normalized_name: 'mathieu', user_id: null, avatar_url: null },
    { id: 3, name: 'Eddy', normalized_name: 'eddy', user_id: null, avatar_url: VALID_SUPABASE_AVATAR },
    { id: 4, name: 'Johan', normalized_name: 'johan', user_id: null, avatar_url: null },
  ];

  // Unlinked user matching an existing guest profile
  const resUnlinked = resolveProfileForAccount({
    profiles,
    user: {
      id: USER_A,
      email: 'eddy@gmail.com',
      user_metadata: {
        full_name: 'Eddy',
        avatar_url: 'https://lh3.googleusercontent.com/a/external.png',
      },
    },
  });
  assert.equal(resUnlinked.linkedProfile, null);
  assert.equal(resUnlinked.suggestedName, 'Eddy');
  assert.equal(resUnlinked.suggestedAvatar, null);
  assert.equal(resUnlinked.matchingUnclaimedProfile?.id, 3);
  // Wout is already verified so must NOT appear in claimable list
  assert.deepEqual(
    resUnlinked.claimableProfiles.map((p) => p.name),
    ['Eddy', 'Johan', 'Mathieu']
  );

  // Already linked user
  assert.equal(resolveLinkedProfile(profiles, USER_B)?.id, 1);
  assert.equal(resolveLinkedProfile(profiles, USER_A), null);

  // Search filter
  assert.deepEqual(
    getClaimableProfiles(profiles, 'mat').map((p) => p.name),
    ['Mathieu']
  );
});

test('OTP / email helpers and stripOAuthParamsFromUrl work reliably', () => {
  assert.equal(normalizeOtpCode('12 3-4a5b678'), '123456');
  assert.equal(isValidOtpCode('123456'), true);
  assert.equal(isValidOtpCode('12345'), false);
  assert.equal(isValidOtpCode('12345a'), false);

  assert.equal(isValidEmail('coureur@letape.be'), true);
  assert.equal(isValidEmail('invalid@'), false);
  assert.equal(isValidEmail('not an email'), false);

  assert.equal(
    stripOAuthParamsFromUrl(
      'https://letape.vercel.app/players?code=abc123&state=xyz&tab=1#top'
    ),
    'https://letape.vercel.app/players?tab=1#top'
  );
  assert.equal(
    stripOAuthParamsFromUrl(
      'https://letape.vercel.app/?error=access_denied&error_description=User+canceled'
    ),
    'https://letape.vercel.app/'
  );
  assert.equal(
    stripOAuthParamsFromUrl('https://letape.vercel.app/scores'),
    'https://letape.vercel.app/scores'
  );
});

test('buildOAuthRedirectUrl preserves /join/:raceUid?pin=XXXX and strips stale OAuth callback params', () => {
  assert.equal(
    buildOAuthRedirectUrl('https://l-tape.vercel.app/join/race_abc123?pin=4821'),
    'https://l-tape.vercel.app/join/race_abc123?pin=4821'
  );
  assert.equal(
    buildOAuthRedirectUrl(
      'https://l-tape.vercel.app/join/race_abc123?pin=4821&code=pkce_xyz&state=abc&error=access_denied#frag'
    ),
    'https://l-tape.vercel.app/join/race_abc123?pin=4821'
  );
  assert.equal(
    buildOAuthRedirectUrl('https://l-tape.vercel.app/players'),
    'https://l-tape.vercel.app/players'
  );
  assert.equal(
    buildOAuthRedirectUrl('https://l-tape.vercel.app/?code=stale'),
    'https://l-tape.vercel.app/'
  );
  assert.equal(buildOAuthRedirectUrl('not-a-url'), '');
  assert.equal(buildOAuthRedirectUrl(''), '');
});
