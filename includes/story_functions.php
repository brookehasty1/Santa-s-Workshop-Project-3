<?php
// Story chapters and unlock progression.

require_once __DIR__ . '/functions.php';

function story_progress($userId)
{
    $row = query('SELECT unlocked, bookmark, finished FROM story_progress WHERE user_id = ?', [$userId])->fetch();
    if (!$row) {
        return ['unlocked' => 1, 'bookmark' => 1, 'finished' => false];
    }
    return ['unlocked' => (int) $row['unlocked'], 'bookmark' => (int) $row['bookmark'], 'finished' => (bool) $row['finished']];
}

/** All chapters */
function story_overview($userId)
{
    $progress = story_progress($userId);
    $chapters = [];
    foreach (query('SELECT chapter_no, title, body, required_size FROM story_chapters ORDER BY chapter_no') as $c) {
        $open = (int) $c['chapter_no'] <= $progress['unlocked'];
        $chapters[] = [
            'chapter' => (int) $c['chapter_no'],
            'required_size' => (int) $c['required_size'],
            'unlocked' => $open,
            'title' => $open ? $c['title'] : null,
            'body' => $open ? $c['body'] : null,
        ];
    }
    return ['progress' => $progress, 'chapters' => $chapters];
}

function story_chapter($userId, $chapterNo)
{
    $c = query('SELECT chapter_no, title, body, required_size FROM story_chapters WHERE chapter_no = ?', [$chapterNo])->fetch();
    if (!$c) {
        throw new ApiError(404, 'not_found', 'No such chapter.');
    }
    if ($chapterNo > story_progress($userId)['unlocked']) {
        throw new ApiError(403, 'chapter_locked', 'Finish the earlier puzzles first.');
    }
    return $c;
}

/** Save where to resume reading. */
function story_set_bookmark($userId, $chapterNo)
{
    story_chapter($userId, $chapterNo);
    query('INSERT INTO story_progress (user_id, bookmark) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE bookmark = VALUES(bookmark)', [$userId, $chapterNo]);
    return story_progress($userId);
}

/**
 * Advance one chapter if this completed run is the required size and was
 * started after the current chapter was unlocked. Call inside a transaction.
 */
function story_try_unlock($userId, array $run)
{
    if ($run['status'] !== 'completed') {
        throw new ApiError(409, 'not_completed', 'Only completed games unlock chapters.');
    }
    $progress = story_progress($userId);
    $none = ['unlocked_now' => false, 'progress' => $progress];
    $current = $progress['unlocked'];
    $required = query('SELECT required_size FROM story_chapters WHERE chapter_no = ?', [$current])->fetchColumn();
    if ($progress['finished'] || $required === false || (int) $required !== (int) $run['board_size']) {
        return $none;
    }
    if (query('SELECT 1 FROM story_unlocks WHERE session_id = ?', [$run['id']])->fetch()) {
        return $none;
    }
    $since = query('SELECT unlocked_at FROM story_unlocks WHERE user_id = ? AND chapter_no = ?',
        [$userId, $current - 1])->fetchColumn();
    if ($since !== false && $run['started_at'] < $since) {
        return $none;
    }

    $last = (int) query('SELECT MAX(chapter_no) FROM story_chapters')->fetchColumn();
    $next = min($current + 1, $last);
    $finished = $current === $last ? 1 : 0;
    query('INSERT INTO story_unlocks (user_id, chapter_no, session_id) VALUES (?, ?, ?)', [$userId, $current, $run['id']]);
    query('INSERT INTO story_progress (user_id, unlocked, bookmark, finished) VALUES (?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE unlocked = VALUES(unlocked), bookmark = VALUES(bookmark), finished = VALUES(finished)',
        [$userId, $next, $next, $finished]);
    return ['unlocked_now' => true, 'progress' => story_progress($userId)];
}
