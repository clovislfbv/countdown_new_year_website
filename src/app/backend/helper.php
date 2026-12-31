<?php
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Methods: POST, GET, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type');

    require_once __DIR__ . '/queue.php';
    require_once __DIR__ . '/time.php';

    if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
        exit(0);
    }
    
    if (isset($_POST["action"])){
        $action = $_POST["action"];
 // Guests (QR code token) may only search and edit the queue.
 $guest_actions = ['search_songs', 'spo2ytb', 'get_song', 'get_queue', 'remove_song', 'reorder', 'control', 'play_now', 'advance', 'load_playlist', 'replace_song', 'default_move', 'default_replace'];
        require_access(!in_array($action, $guest_actions, true));

        switch ($action) {
     case "time":
  server_time();
  break;

     case "live":
         live();
  break;

     case "create_new_page":
  create_new_page();
  break;

     case "delete_page":
  delete_page();
         break;

     case "get_song":
         get_song();
  break;

     case "get_default_song":
         get_default_song();
         break;

            case "add_default_song":
  add_default_song();
         break;

     case "get_available_tracks":
         get_available_tracks();
  break;

     case "search_songs":
  search_songs();
         break;

     case "spo2ytb":
  spo2ytb();
  break;

     case "host_session":
         host_session();
         break;

     case "get_queue":
  send_state(with_state());
  break;

     case "remove_song":
         remove_from_queue();
  break;

     case "play_now":
         play_now();
         break;

     case "advance":
         advance();
         break;

     case "load_playlist":
         load_playlist();
         break;

     case "resolve_song":
         resolve_song();
  break;

     case "default_track":
  default_track();
  break;

     case "report_player":
     report_player();
     break;

        case "replace_song":
            replace_song();
     break;

 case "default_move":
     default_move();
     break;

        case "default_replace":
     default_replace();
            break;

        case "reorder":
            reorder_queue();
     break;

        case "control":
     control_player();
     break;
        }
    }

    function live() {
        $channels = array_slice(explode(',', (string)($_POST['channels'] ?? '')), 0, 60);
        $channels = preg_grep('/^\w{1,40}$/', $channels);
        $output = [];
        if ($channels) {
     exec('python3 live.py ' . implode(' ', array_map('escapeshellarg', $channels)), $output);
 }
        $found = json_decode($output[0] ?? '', true);
        header('Content-Type: application/json');
        echo json_encode(['lives' => $found['lives'] ?? []]);
    }

    function create_new_page(){
        $page_name = $_POST["page_name"];
        $page_content = $_POST["page_content"];
        $file = fopen("../html/$page_name.html", "w");
        fwrite($file, $page_content);
        fclose($file);
    }

    function delete_page(){
        $page_name = $_POST["page_name"];
        unlink("../html/$page_name.html");
    }

    function get_song(){
        $output=null;
        $retval=null;
        exec('python3 dl_youtube.py ' . escapeshellarg($_POST["url"]), $output, $retval);

        if (!empty($output) && isset($output[0])) {
            $song_data = json_decode($output[0], true);
            if (is_array($song_data) && (($song_data['status'] ?? '') === 'success')) {
                add_to_queue($song_data);
            }
        }

        $output_json = json_encode($output);
        echo $output_json;
    }

    function get_available_tracks(){
        session_start();
        $output=null;
        $retval=null;
        $query = $_POST["q"];
        for ($i = 0; $i < strlen($query); $i++){
            if ($query[$i] == " "){
                $query[$i] = "+";
            }
        }
        $bearer_token = $_SESSION["bearer_token"];
        $request = "curl --request GET --url 'https://api.spotify.com/v1/search?q=" . $query . "&type=track' --header 'Authorization: Bearer " . $bearer_token . "'";
        print_r($request);
        exec($request, $output, $retval);
        echo json_encode($output);
    }

    function get_default_song(){
        $output=null;
        $retval=null;
        exec('python3 dl_youtube.py https://www.youtube.com/watch\?v\=dQw4w9WgXcQ\&ab_channel\=RickAstley', $output, $retval);
        $output_json = json_encode($output);
        echo $output_json;
    }

    function add_default_song(){
        $url = $_POST["url_song"];
        $video_id = explode("?v=", $url)[1];
        $id = explode("&", $video_id)[0];
        $test = explode('<title>', file_get_contents("https://www.youtube.com/watch?v=VideoIDHERE"))[1];
        print_r($test);

        $title = explode('</title>', $test)[0];
        print_r($title);

        $request = "INSERT INTO default_songs (url, title) VALUES ('" . $url . "', '" . $title . "')";
        $GLOBALS['conn']->query($request);
    }

    function search_in($script, $source) {
        $output = [];
        exec('python3 ' . $script . ' ' . escapeshellarg($_POST["query"]), $output);
 $found = json_decode($output[0] ?? '', true);
 if (!is_array($found)) {
     return [];
        }
        return array_map(function ($song) use ($source) {
            $song['source'] = $source;
     return $song;
        }, $found);
    }

    // Alternates both sources; one failing does not hide the other.
    function search_songs() {
        $spotify = search_in('spotify.py', 'Spotify');
        $youtube = search_in('ytmusic.py', 'YouTube Music');
        $merged = [];
        for ($i = 0; $i < max(count($spotify), count($youtube)); $i++) {
            if (isset($spotify[$i])) $merged[] = $spotify[$i];
     if (isset($youtube[$i])) $merged[] = $youtube[$i];
        }
 echo json_encode([json_encode($merged)]);
    }

    function normalize_spotify_input($spotify_input) {
        $spotify_input = trim((string)$spotify_input);

        // Convert URI format like spotify:track:ID into open.spotify.com URL.
        if (strpos($spotify_input, 'spotify:') === 0) {
            $parts = explode(':', $spotify_input);
            if (count($parts) === 3) {
                $entity_type = $parts[1];
                $entity_id = $parts[2];
                return "https://open.spotify.com/{$entity_type}/{$entity_id}";
            }
        }

        return $spotify_input;
    }

    function spotify_to_youtube_url($spotify_input) {
        $spo_url = normalize_spotify_input($spotify_input);
        if ($spo_url === '') {
            return null;
        }

        $output = null;
        $retval = null;
        exec('python3 spo2ytb.py ' . escapeshellarg($spo_url), $output, $retval);

        if (empty($output)) {
            return null;
        }

        $decoded = json_decode(implode("\n", $output), true);
        if (!is_array($decoded) || ($decoded['status'] ?? 'error') !== 'success') {
            return null;
        }

        return $decoded['youtube_url'] ?? null;
    }

    function spo2ytb() {
        $spo_url = $_POST["spo_url"] ?? '';
        $youtube_url = spotify_to_youtube_url($spo_url);

        header('Content-Type: application/json');
        if ($youtube_url !== null) {
            echo json_encode([
                'results' => [
                    [
                        'url' => $youtube_url,
                    ]
                ]
            ]);
        } else {
            http_response_code(500);
            echo json_encode(['error' => 'Failed to convert Spotify URL to YouTube URL']);
        }
    }
?>