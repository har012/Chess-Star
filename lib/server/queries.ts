// Stable operation names are shared with the MongoDB service. D1 uses these SQL statements during migration.
export const queries = {
  findGuest: "SELECT 1 FROM guests WHERE email=?",
  sessionAccount:
    "SELECT a.id,a.email FROM sessions s JOIN accounts a ON s.user=a.id WHERE s.token=? AND s.expires>?",
  countAttempt:
    "INSERT INTO rate_limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
  storeChallenge:
    "INSERT INTO challenges(ticket,email,digest,attempts,created,expires) VALUES(?,?,?,5,?,?) ON CONFLICT(email) DO UPDATE SET ticket=excluded.ticket,digest=excluded.digest,attempts=5,created=excluded.created,expires=excluded.expires WHERE challenges.created<=? RETURNING ticket",
  discardChallenge: "DELETE FROM challenges WHERE ticket=?",
  tryChallenge:
    "UPDATE challenges SET attempts=attempts-1 WHERE ticket=? AND attempts>0 AND expires>? RETURNING email,digest",
  consumeChallenge: "DELETE FROM challenges WHERE ticket=? RETURNING ticket",
  ensureAccount:
    "INSERT INTO accounts(id,email) VALUES(?,?) ON CONFLICT(email) DO NOTHING",
  createSession:
    "INSERT INTO sessions(token,user,expires) SELECT ?,id,? FROM accounts WHERE email=?",
  deleteSession: "DELETE FROM sessions WHERE token=?",
  rounds: "SELECT id FROM rounds ORDER BY id",
  heartbeat: "SELECT count FROM rate_limits WHERE key='cron-heartbeat'",
  lastRun: "SELECT count FROM rate_limits WHERE key='director'",
  pendingNotices:
    "SELECT COUNT(*) AS n FROM notices WHERE provider_id IS NULL OR obsolete=1",
  myGames: "SELECT * FROM games WHERE white=? OR black=? ORDER BY round,slot",
  playerNames: "SELECT id,name FROM entries WHERE id=? OR id=?",
  guests: "SELECT email FROM guests ORDER BY email",
  reports:
    "SELECT d.id,d.game,d.note,d.resolution,e.name FROM disputes d JOIN entries e ON e.id=d.player ORDER BY d.created DESC LIMIT 100",
  noticeCount: "SELECT COUNT(*) AS n FROM notices",
  failedReplays:
    "SELECT COUNT(*) AS n FROM replay_delivery WHERE state='failed'",
  removeGuest: "DELETE FROM guests WHERE email=?",
  addGuest: "INSERT OR IGNORE INTO guests(email,added) VALUES(?,?)",
  resolveReport:
    "UPDATE disputes SET resolution=? WHERE id=? AND resolution IS NULL RETURNING id",
  retryReplays:
    "UPDATE replay_delivery SET state='pending',provider=NULL,next=0,attempt=attempt+1 WHERE state='failed'",
  addEntry:
    "INSERT INTO entries(id,name,joined,pool) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING",
  openReport:
    "SELECT id FROM disputes WHERE game=? AND player=? AND resolution IS NULL",
  addReport:
    "INSERT INTO disputes(id,game,player,note,created) VALUES(?,?,?,?,?)",
  addGuardedNotices:
    "INSERT OR IGNORE INTO notices(id,recipient,subject,body,game,appointment,due) SELECT n.value->>'id',n.value->>'recipient',n.value->>'subject',n.value->>'body',n.value->>'game',n.value->>'appointment',n.value->>'due' FROM json_each(?) n WHERE EXISTS(SELECT 1 FROM games WHERE id=? AND json_extract(data,'$.stamp')=?)",
  entries: "SELECT * FROM entries ORDER BY joined,id",
  summaries:
    "SELECT id, round, slot, white, black, result, winner FROM games ORDER BY round,slot",
  game: "SELECT * FROM games WHERE id=?",
  addNotices:
    "INSERT OR IGNORE INTO notices(id,recipient,subject,body,game,appointment,due) SELECT n.value->>'id',n.value->>'recipient',n.value->>'subject',n.value->>'body',n.value->>'game',n.value->>'appointment',n.value->>'due' FROM json_each(?) n",
  updateGame:
    "UPDATE games SET white=?,black=?,result=?,winner=?,data=?,version=version+1 WHERE id=? AND version=?",
  cancelNotices:
    "UPDATE notices SET obsolete=1 WHERE game=? AND EXISTS(SELECT 1 FROM games WHERE id=? AND json_extract(data,'$.stamp')=?)",
  addGames:
    "INSERT INTO games(id,round,slot,white,black,winner,result,data,version) SELECT value->>'id',value->>'round',value->>'slot',value->>'white',value->>'black',value->>'winner',value->>'result',json_extract(value,'$.data'),0 FROM json_each(?)",
  createRound: "INSERT INTO rounds(id,published) VALUES(?,?)",
  publishedRound: "SELECT id FROM rounds WHERE id=?",
  waitingConsolation:
    "SELECT id FROM entries e WHERE pool='consolation' AND NOT EXISTS(SELECT 1 FROM games g WHERE g.round=0 AND (g.white=e.id OR g.black=e.id)) ORDER BY joined,id LIMIT 2",
  addConsolation:
    "INSERT INTO games(id,round,slot,white,black,data,version) SELECT ?,0,(SELECT COALESCE(MAX(slot),-1)+1 FROM games WHERE round=0),?,?,?,0 WHERE NOT EXISTS(SELECT 1 FROM games WHERE round=0 AND (white IN (?,?) OR black IN (?,?)))",
  openGames: "SELECT * FROM games WHERE result IS NULL",
  roundIds: "SELECT id FROM rounds",
  dueNotices:
    "SELECT n.*,a.email FROM notices n JOIN accounts a ON a.id=n.recipient WHERE n.lease<=? AND (n.obsolete=1 OR (?=1 AND n.provider_id IS NULL) OR n.due<=?) ORDER BY n.obsolete DESC,n.due LIMIT 24",
  claimNotice:
    "UPDATE notices SET lease=? WHERE id=? AND lease<=? RETURNING obsolete",
  scheduleNotice: "UPDATE notices SET provider_id=?, lease=0 WHERE id=?",
  removeNotice: "DELETE FROM notices WHERE id=?",
  leaseDirector:
    "INSERT INTO rate_limits(key,count,expires) VALUES('director',0,?) ON CONFLICT(key) DO UPDATE SET expires=excluded.expires WHERE rate_limits.expires<=? RETURNING key",
  expireSessions: "DELETE FROM sessions WHERE expires<=?",
  expireChallenges: "DELETE FROM challenges WHERE expires<=?",
  expireLimits: "DELETE FROM rate_limits WHERE expires<=? AND key!='director'",
  completeDirector:
    "UPDATE rate_limits SET count=? WHERE key='director' AND expires=?",
  enqueueBlackReplay:
    "INSERT OR IGNORE INTO replay_delivery(id,game,player,revision,state,next) SELECT id||'/'||version||'/'||black,id,black,version,'pending',0 FROM games WHERE result IS NOT NULL AND white IS NOT NULL AND black IS NOT NULL AND json_extract(data,'$.replayPurgedAt') IS NULL",
  enqueueWhiteReplay:
    "INSERT OR IGNORE INTO replay_delivery(id,game,player,revision,state,next) SELECT id||'/'||version||'/'||white,id,white,version,'pending',0 FROM games WHERE result IS NOT NULL AND white IS NOT NULL AND black IS NOT NULL AND json_extract(data,'$.replayPurgedAt') IS NULL",
  dueReplays:
    "SELECT r.*,a.email,w.name AS white_name,b.name AS black_name FROM replay_delivery r JOIN games g ON g.id=r.game AND g.version=r.revision JOIN accounts a ON a.id=r.player JOIN entries w ON w.id=g.white JOIN entries b ON b.id=g.black WHERE r.state='pending' AND r.next<=? ORDER BY r.next LIMIT 12",
  claimReplay:
    "UPDATE replay_delivery SET next=? WHERE id=? AND state='pending' AND next<=? RETURNING id",
  gameRevision: "SELECT * FROM games WHERE id=? AND version=?",
  scheduleReplay:
    "UPDATE replay_delivery SET provider=?,next=? WHERE id=? AND next=?",
  awaitingPlayer:
    "SELECT id FROM replay_delivery WHERE id=? AND state='awaiting'",
  awaitPlayer:
    "UPDATE replay_delivery SET state='awaiting',provider=?,next=? WHERE id=? AND next=?",
  confirmPlayer:
    "UPDATE replay_delivery SET state='delivered' WHERE id=? AND state='awaiting'",
  resendPlayer:
    "UPDATE replay_delivery SET state='pending',provider=NULL,attempt=attempt+1 WHERE id=? AND state='awaiting' AND next<=?",
  updateReplay:
    "UPDATE replay_delivery SET state=?,next=? WHERE id=? AND next=?",
  purgeReplays:
    "UPDATE games SET data=json_set(data,'$.moves',json('[]'),'$.rapidMoves',NULL,'$.ready',json('[]'),'$.proposal',NULL,'$.replayPurgedAt',?),version=version+1 WHERE result IS NOT NULL AND json_extract(data,'$.replayPurgedAt') IS NULL AND 2=(SELECT COUNT(DISTINCT r.player) FROM replay_delivery r WHERE r.game=games.id AND r.revision=games.version AND r.player IN(games.white,games.black) AND r.state='delivered')",
  removeOldReceipts:
    "DELETE FROM replay_delivery WHERE NOT EXISTS (SELECT 1 FROM games g WHERE g.id=replay_delivery.game AND g.version=replay_delivery.revision)",
  recordHeartbeat:
    "INSERT INTO rate_limits(key,count,expires) VALUES('cron-heartbeat',?,?) ON CONFLICT(key) DO UPDATE SET count=excluded.count,expires=excluded.expires",
} as const;
