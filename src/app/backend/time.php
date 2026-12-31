<?php
    // One NTP exchange: [round trip, seconds to add to our clock], null on failure.
    function ntp_sample() {
        $socket = @fsockopen('udp://fr.pool.ntp.org', 123, $errno, $error, 1);
 if (!$socket) {
     return null;
        }
        stream_set_timeout($socket, 1);
        $sent = microtime(true);
        fwrite($socket, "\x1b" . str_repeat("\0", 47));
        $reply = (string)fread($socket, 48);
 $back = microtime(true);
 fclose($socket);
        if (strlen($reply) !== 48) {
     return null;
        }
        $words = unpack('N12', $reply);
        // NTP counts from 1900. Words 9-10: request received, 11-12: reply sent.
 $time = fn($i) => $words[$i] - 2208988800 + $words[$i + 1] / 4294967296;
        $delay = ($back - $sent) - ($time(11) - $time(9));
        return [$delay, (($time(9) - $sent) + ($time(11) - $back)) / 2];
    }

    function server_time() {
        // A slow exchange is imprecise: keep the fastest one, and only if it is fast.
 $samples = array_filter(array_map(fn() => ntp_sample(), range(1, 5)));
        sort($samples);
 $offset = $samples && $samples[0][0] < 0.1 ? $samples[0][1] : null;
 header('Content-Type: application/json');
        // "drift": milliseconds this computer's clock is behind, for checking.
        echo json_encode([
            'now' => $offset === null ? null : (int)round((microtime(true) + $offset) * 1000),
     'drift' => $offset === null ? null : (int)round($offset * 1000),
 ]);
    }
?>
