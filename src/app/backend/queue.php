<?php
    // Party state lives in /tmp: outside the web root, reset when the container restarts.
    const TOKEN_FILE = '/tmp/party_token';
    const QUEUE_FILE = '/tmp/party_queue.json';

    function party_token() {
 $file = fopen(TOKEN_FILE, 'c+');
 flock($file, LOCK_EX);
        $token = trim(stream_get_contents($file));
 if ($token === '') {
     $token = bin2hex(random_bytes(16));
     fwrite($file, $token);
        }
 fclose($file);
        return $token;
    }

    function is_host() {
 $expected = (string)getenv('HOST_KEY');
 return $expected !== '' && hash_equals($expected, (string)($_POST['key'] ?? ''));
    }

    function require_access($host_only) {
        $allowed = is_host()
     || (!$host_only && hash_equals(party_token(), (string)($_POST['key'] ?? '')));
        if (!$allowed) {
     http_response_code(403);
     header('Content-Type: application/json');
     echo json_encode(['error' => 'forbidden']);
     exit;
        }
    }

    // Reads the party state under an exclusive lock and saves what $change returns.
    function with_state($change = null) {
        $file = fopen(QUEUE_FILE, 'c+');
        flock($file, LOCK_EX);
 $state = json_decode(stream_get_contents($file), true);
        if (!isset($state['queue'])) {
     $state = ['current' => null, 'queue' => [], 'history' => []];
        }
        if ($change !== null) {
     $state = $change($state);
     $state['queue'] = array_values($state['queue']);
     ftruncate($file, 0);
     rewind($file);
     fwrite($file, json_encode($state));
        }
 fclose($file);
        return $state;
    }

    function send_state($state) {
 header('Content-Type: application/json');
        $full = $state + default_status();
        // The host may have gone back in the default playlist: it knows best what is playing.
        if (($full['current'] ?? null) === null && !empty($full['player']['title']) && !empty($full['default'])) {
     $full['default']['title'] = $full['player']['title'];
     $full['default']['thumbnail'] = $full['player']['thumbnail'];
        }
 echo json_encode($full);
    }

    // Puts $song in the player and moves the previous one to the history (newest first).
    function set_current($state, $song) {
        if ($state['current'] !== null) {
     array_unshift($state['history'], $state['current']);
     $state['history'] = array_slice($state['history'], 0, 50);
        }
        $state['current'] = $song;
        return $state;
    }

    // Adding never interrupts: the song waits until the current one ends.
    function add_to_queue($song) {
 return with_state(function ($state) use ($song) {
     $state['queue'][] = [
         'id' => bin2hex(random_bytes(8)),
  'title' => $song['title'] ?? 'Unknown title',
  'thumbnail' => $song['thumbnail'] ?? '',
  'file' => $song['original_file'] ?? '',
            ];
     return $state;
        });
    }

    // The current song ended or was skipped. An outdated id does nothing,
    // so two requests for the same song cannot skip twice.
    function advance() {
 $id = $_POST['id'] ?? '';
 send_state(with_state(function ($state) use ($id) {
     if (($state['current']['id'] ?? '') !== $id) {
         return $state;
     }
     $next = array_shift($state['queue']);
     return set_current($state, $next);
 }));
    }

    // Replaces the current song with a queued one, right away.
    function play_now() {
        $id = $_POST['id'] ?? '';
        send_state(with_state(function ($state) use ($id) {
            $from = array_search($id, array_column($state['queue'], 'id'), true);
     if ($from === false) {
         return $state;
     }
     [$song] = array_splice($state['queue'], $from, 1);
     return set_current($state, $song);
 }));
    }

    function remove_from_queue() {
        $id = $_POST['id'] ?? '';
        send_state(with_state(function ($state) use ($id) {
     $state['queue'] = array_filter($state['queue'], fn($song) => $song['id'] !== $id);
     return $state;
        }));
    }

    function reorder_queue() {
        $id = $_POST['id'] ?? '';
        $to = max(0, (int)($_POST['index'] ?? 0));
 send_state(with_state(function ($state) use ($id, $to) {
     $from = array_search($id, array_column($state['queue'], 'id'), true);
            if ($from !== false) {
         $moved = array_splice($state['queue'], $from, 1);
  array_splice($state['queue'], $to, 0, $moved);
     }
            return $state;
        }));
    }

    // The song picked on a phone as a replacement. It is downloaded later, like a playlist song.
    function requested_song() {
 $source = (string)($_POST['url'] ?? '');
        $allowed = '~^https://(open\.spotify\.com/(intl-\w+/)?track/|((www|music)\.)?youtube\.com/watch\?|youtu\.be/)~';
        if (!preg_match($allowed, $source)) {
     fail_edit(400, 'unsupported link');
        }
 $thumbnail = (string)($_POST['thumbnail'] ?? '');
        // Cut on characters, not bytes: half an accent would break the JSON.
        preg_match('/^.{0,200}/su', (string)($_POST['title'] ?? '') ?: $source, $cut);
        $title = $cut[0] ?? $source;
 return [
     'title' => $title,
     'thumbnail' => strpos($thumbnail, 'https://') === 0 ? $thumbnail : '',
     'source' => $source,
        ];
    }

    function fail_edit($code, $message) {
        http_response_code($code);
        header('Content-Type: application/json');
        echo json_encode(['error' => $message]);
 exit;
    }

    // Puts another song at the place of a queued one.
    function replace_song() {
        $id = $_POST['id'] ?? '';
        $song = requested_song();
        send_state(with_state(function ($state) use ($id, $song) {
     $at = array_search($id, array_column($state['queue'], 'id'), true);
     if ($at === false) {
  fail_edit(409, 'song no longer queued');
            }
     $state['queue'][$at] = ['id' => bin2hex(random_bytes(8)), 'file' => ''] + $song;
     return $state;
        }));
    }

    // Changes the default playlist. $change receives its tracks in playing order, next one first.
    function edit_default($change) {
        // with_state is only used for its lock here.
        send_state(with_state(function ($state) use ($change) {
     $cache = cached_default();
     if (!$cache) {
         fail_edit(409, 'default playlist not loaded');
     }
     $count = count($cache['tracks']);
     $next = (int)@file_get_contents(DEFAULT_NEXT) % $count;
     $ordered = array_merge(array_slice($cache['tracks'], $next), array_slice($cache['tracks'], 0, $next));
     $at = array_search($_POST['source'] ?? '', array_column($ordered, 'source'), true);
     if ($at === false) {
  fail_edit(409, 'song no longer in the playlist');
     }
     $ordered = $change($ordered, $at);
     foreach ($ordered as $offset => $track) {
         $cache['tracks'][($next + $offset) % $count] = $track;
     }
     $cache['version'] = ($cache['version'] ?? 0) + 1;
     file_put_contents(DEFAULT_CACHE, json_encode($cache), LOCK_EX);
     return $state;
        }));
    }

    function default_move() {
        edit_default(function ($tracks, $at) {
            // The last place belongs to the song being played.
     $last = count($tracks) - ((int)@file_get_contents(DEFAULT_NEXT) > 0 ? 2 : 1);
     $to = max(0, min($last, (int)($_POST['index'] ?? 0)));
            $moved = array_splice($tracks, $at, 1);
     array_splice($tracks, $to, 0, $moved);
            return $tracks;
        });
    }

    function default_replace() {
        $song = requested_song();
        edit_default(function ($tracks, $at) use ($song) {
     $tracks[$at] = $song;
     return $tracks;
 });
    }

    // Back to the last guest song; the current one will play again right after.
    // New ids, because the host ignores the ids of songs it has finished.
    function go_back($state) {
        foreach ($state['history'] as $at => $song) {
     if (!empty($song['failed'])) {
         continue;
     }
     array_splice($state['history'], $at, 1);
     array_unshift($state['queue'], ['id' => bin2hex(random_bytes(8))] + $state['current']);
     $state['current'] = ['id' => bin2hex(random_bytes(8))] + $song;
     return $state;
        }
 return null;
    }

    // What the host is really playing, so that phones show the right button and title.
    function report_player() {
 send_state(with_state(function ($state) {
     $state['player'] = [
  'playing' => ($_POST['playing'] ?? '') === '1',
  'title' => (string)($_POST['title'] ?? ''),
  'thumbnail' => (string)($_POST['thumbnail'] ?? ''),
     ];
     return $state;
        }));
    }

    // Remote control of the host player.
    function control_player() {
        $name = $_POST['command'] ?? '';
        $id = $_POST['id'] ?? '';
        send_state(with_state(function ($state) use ($name, $id) {
     if ($name === 'skip' && ($state['current'] !== null || $state['queue'])) {
         // An outdated id does nothing: two phones cannot skip twice.
  if (($state['current']['id'] ?? '') !== $id) {
      return $state;
         }
  $next = array_shift($state['queue']);
  return set_current($state, $next);
            }
     if ($name === 'previous' && $state['current'] !== null) {
  if ($state['current']['id'] !== $id) {
      return $state;
  }
  $back = go_back($state);
  if ($back !== null) {
      return $back;
  }
     }
     if (($name === 'play' || $name === 'pause') && isset($state['player'])) {
  $state['player']['playing'] = $name === 'play';
     }
     if (in_array($name, ['play', 'pause', 'restart', 'skip', 'previous'], true)) {
  // The host runs each new command number once.
  $state['command'] = ['seq' => ($state['command']['seq'] ?? 0) + 1, 'name' => $name];
     }
     return $state;
        }));
    }

    // "New Year's Eve Party!" by Spotify, unless DEFAULT_PLAYLIST says otherwise.
    const NEW_YEAR_PLAYLIST = 'https://open.spotify.com/playlist/37i9dQZF1DXbItiCR5vXj7';
    const DEFAULT_CACHE = '/tmp/default_playlist.json';

    function read_playlist($url, $limit) {
        $output = [];
        exec('python3 playlist.py ' . escapeshellarg($url) . ' ' . (int)$limit, $output);
        $result = json_decode(end($output) ?: '', true);
 return ($result['status'] ?? '') === 'success' && $result['tracks'] ? $result : null;
    }

    // Returns the song with its audio file, downloading it first. Null on failure.
    function download_track($source) {
 if (strpos($source, 'https://open.spotify.com/') === 0) {
     $source = spotify_to_youtube_url($source);
        }
 if (!$source) {
     return null;
        }
 $output = [];
        exec('python3 dl_youtube.py ' . escapeshellarg($source), $output);
 $song = json_decode($output[0] ?? '', true);
        return ($song['status'] ?? '') === 'success' ? $song : null;
    }

    // Replaces what is waiting. The current song keeps playing.
    function load_playlist() {
 $playlist = read_playlist($_POST['url'] ?? '', 100);
        if (!$playlist) {
     http_response_code(400);
     header('Content-Type: application/json');
     echo json_encode(['error' => 'unreadable playlist']);
     return;
 }
        send_state(with_state(function ($state) use ($playlist) {
     $state['queue'] = array_map(
  fn($track) => ['id' => bin2hex(random_bytes(8)), 'file' => '', 'playlist' => $playlist['name']] + $track,
                $playlist['tracks']
            );
     return $state;
        }));
    }

    // Downloads a playlist song shortly before the host needs it.
    function resolve_song() {
 $id = $_POST['id'] ?? '';
 $state = with_state();
        $songs = array_merge([$state['current']], $state['queue']);
        $source = null;
 foreach ($songs as $song) {
            if (($song['id'] ?? '') === $id) {
  $source = $song['source'] ?? null;
     }
        }
        $downloaded = $source ? download_track($source) : null;
        $change = $downloaded ? ['file' => $downloaded['original_file']] : ['failed' => true];
        $apply = fn($song) => ($song['id'] ?? '') === $id ? array_merge($song, $change) : $song;

        send_state(with_state(function ($state) use ($apply) {
     if ($state['current'] !== null) {
         $state['current'] = $apply($state['current']);
     }
     $state['queue'] = array_map($apply, $state['queue']);
            return $state;
        }));
    }

    const DEFAULT_NEXT = '/tmp/default_next';

    function cached_default() {
 $cache = json_decode((string)@file_get_contents(DEFAULT_CACHE), true);
        return isset($cache['tracks']) ? $cache : null;
    }

    // What the default playlist is playing and what it will play next.
    function default_status() {
 $cache = cached_default();
        if (!$cache) {
     return ['upcoming' => [], 'default' => null, 'defaultVersion' => 0];
 }
        $tracks = $cache['tracks'];
 $index = (int)@file_get_contents(DEFAULT_NEXT);
 $next = $index % count($tracks);
 $rotated = array_merge(array_slice($tracks, $next), array_slice($tracks, 0, $next));
        // The host asks for a track ahead of time: the one before it is playing.
        $playing = $index > 0 ? array_pop($rotated) : null;
 return [
     'upcoming' => array_map(fn($track) => ['title' => $track['title'], 'source' => $track['source']], $rotated),
     'defaultVersion' => $cache['version'] ?? 0,
            'default' => [
         'playlist' => $cache['name'],
  'title' => $playing['title'] ?? '',
         'thumbnail' => $playing['thumbnail'] ?? '',
            ],
        ];
    }

    function default_track() {
 // The host asks for each track ahead of time: this is the next to play.
        file_put_contents(DEFAULT_NEXT, (int)($_POST['index'] ?? 0), LOCK_EX);
 $cache = cached_default();
 if (!$cache) {
     $cache = read_playlist(getenv('DEFAULT_PLAYLIST') ?: NEW_YEAR_PLAYLIST, 100);
     if ($cache) {
         file_put_contents(DEFAULT_CACHE, json_encode($cache), LOCK_EX);
     }
 }
        // The host screen starts at 0: a new random order each time it is opened.
        if ($cache && (int)($_POST['index'] ?? 0) === 0) {
     shuffle($cache['tracks']);
     file_put_contents(DEFAULT_CACHE, json_encode($cache), LOCK_EX);
 }
        $tracks = $cache['tracks'] ?? [];

 header('Content-Type: application/json');
        $track = $tracks ? $tracks[(int)($_POST['index'] ?? 0) % count($tracks)] : null;
        $song = $track ? download_track($track['source']) : null;
 if (!$song) {
            http_response_code(502);
     echo json_encode(['error' => 'default track unavailable']);
     return;
 }
        echo json_encode([
     'playlist' => $cache['name'],
     'title' => $track['title'],
     'thumbnail' => $track['thumbnail'],
     'file' => $song['original_file'],
        ]);
    }

    function host_session() {
 header('Content-Type: application/json');
        echo json_encode([
     'token' => party_token(),
     'publicUrl' => rtrim((string)getenv('PUBLIC_URL'), '/'),
 ]);
    }
?>
