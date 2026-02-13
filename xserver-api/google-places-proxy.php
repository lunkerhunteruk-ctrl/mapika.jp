<?php
/**
 * Google Places API プロキシ
 * 物件名と住所から詳細住所と座標を取得
 */

// 設定ファイル読み込み
if (file_exists(__DIR__ . '/config.php')) {
    require_once __DIR__ . '/config.php';
}

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// Google API Key
$apiKey = defined('GOOGLE_PLACES_API_KEY') ? GOOGLE_PLACES_API_KEY : '';

if (empty($apiKey)) {
    echo json_encode(['error' => 'Google API Key not configured'], JSON_UNESCAPED_UNICODE);
    exit;
}

$query = isset($_GET['query']) ? trim($_GET['query']) : '';
$region = isset($_GET['region']) ? trim($_GET['region']) : 'jp';

if (empty($query)) {
    echo json_encode(['error' => 'Query is required'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Google Places Text Search API
$searchUrl = 'https://maps.googleapis.com/maps/api/place/textsearch/json?' . http_build_query([
    'query' => $query,
    'region' => $region,
    'language' => 'ja',
    'key' => $apiKey,
]);

$ch = curl_init();
curl_setopt_array($ch, [
    CURLOPT_URL => $searchUrl,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 10,
]);

$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($httpCode !== 200 || empty($response)) {
    echo json_encode(['error' => 'Failed to search Google Places', 'httpCode' => $httpCode], JSON_UNESCAPED_UNICODE);
    exit;
}

$data = json_decode($response, true);

if ($data['status'] !== 'OK' || empty($data['results'])) {
    echo json_encode([
        'error' => 'No results found',
        'status' => $data['status'] ?? 'UNKNOWN',
        'query' => $query,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

// 最初の結果を使用
$place = $data['results'][0];

$result = [
    'success' => true,
    'place_id' => $place['place_id'] ?? null,
    'name' => $place['name'] ?? null,
    'address' => $place['formatted_address'] ?? null,
    'lat' => $place['geometry']['location']['lat'] ?? null,
    'lng' => $place['geometry']['location']['lng'] ?? null,
    'types' => $place['types'] ?? [],
];

// Place Details APIで詳細情報を取得（オプション）
if (!empty($place['place_id'])) {
    $detailsUrl = 'https://maps.googleapis.com/maps/api/place/details/json?' . http_build_query([
        'place_id' => $place['place_id'],
        'fields' => 'formatted_address,address_components,geometry,name',
        'language' => 'ja',
        'key' => $apiKey,
    ]);

    $ch = curl_init();
    curl_setopt_array($ch, [
        CURLOPT_URL => $detailsUrl,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 10,
    ]);

    $detailsResponse = curl_exec($ch);
    curl_close($ch);

    $detailsData = json_decode($detailsResponse, true);

    if ($detailsData['status'] === 'OK' && !empty($detailsData['result'])) {
        $details = $detailsData['result'];
        $result['address'] = $details['formatted_address'] ?? $result['address'];

        // 住所コンポーネントを解析
        if (!empty($details['address_components'])) {
            $addressParts = [];
            foreach ($details['address_components'] as $component) {
                $types = $component['types'];
                if (in_array('postal_code', $types)) {
                    $addressParts['postal_code'] = $component['long_name'];
                } elseif (in_array('administrative_area_level_1', $types)) {
                    $addressParts['prefecture'] = $component['long_name'];
                } elseif (in_array('locality', $types) || in_array('administrative_area_level_2', $types)) {
                    $addressParts['city'] = $component['long_name'];
                } elseif (in_array('sublocality_level_1', $types) || in_array('sublocality', $types)) {
                    $addressParts['district'] = $component['long_name'];
                } elseif (in_array('sublocality_level_2', $types)) {
                    $addressParts['town'] = $component['long_name'];
                } elseif (in_array('sublocality_level_3', $types) || in_array('sublocality_level_4', $types)) {
                    $addressParts['block'] = ($addressParts['block'] ?? '') . $component['long_name'];
                } elseif (in_array('premise', $types)) {
                    $addressParts['building'] = $component['long_name'];
                }
            }
            $result['address_components'] = $addressParts;
        }

        // より正確な座標
        if (!empty($details['geometry']['location'])) {
            $result['lat'] = $details['geometry']['location']['lat'];
            $result['lng'] = $details['geometry']['location']['lng'];
        }
    }
}

echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
