<?php
/**
 * 物件データの保存・読み込みAPI
 * データはJSONファイルとして保存
 */

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// データ保存ディレクトリ
$dataDir = __DIR__ . '/data';
if (!is_dir($dataDir)) {
    mkdir($dataDir, 0755, true);
}

$propertiesFile = $dataDir . '/properties.json';

// 現在の物件データを読み込む
function loadProperties() {
    global $propertiesFile;
    if (!file_exists($propertiesFile)) {
        return [];
    }
    $json = file_get_contents($propertiesFile);
    $data = json_decode($json, true);
    return is_array($data) ? $data : [];
}

// 物件データを保存
function saveProperties($properties) {
    global $propertiesFile;
    $json = json_encode($properties, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    file_put_contents($propertiesFile, $json, LOCK_EX);
}

$method = $_SERVER['REQUEST_METHOD'];

switch ($method) {
    case 'GET':
        // 物件一覧を取得
        $properties = loadProperties();
        echo json_encode(['success' => true, 'properties' => $properties], JSON_UNESCAPED_UNICODE);
        break;

    case 'POST':
        // 物件を追加/更新
        $input = file_get_contents('php://input');
        $data = json_decode($input, true);

        if (!$data || !isset($data['property'])) {
            http_response_code(400);
            echo json_encode(['error' => 'Invalid data'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $newProperty = $data['property'];
        if (!isset($newProperty['id'])) {
            http_response_code(400);
            echo json_encode(['error' => 'Property ID is required'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $properties = loadProperties();

        // 既存の物件を更新または新規追加
        $found = false;
        foreach ($properties as $i => $prop) {
            if ($prop['id'] === $newProperty['id']) {
                $properties[$i] = $newProperty;
                $found = true;
                break;
            }
        }
        if (!$found) {
            $properties[] = $newProperty;
        }

        saveProperties($properties);
        echo json_encode(['success' => true, 'property' => $newProperty], JSON_UNESCAPED_UNICODE);
        break;

    case 'DELETE':
        // 物件を削除
        $input = file_get_contents('php://input');
        $data = json_decode($input, true);

        if (!$data || !isset($data['ids'])) {
            http_response_code(400);
            echo json_encode(['error' => 'Property IDs are required'], JSON_UNESCAPED_UNICODE);
            exit;
        }

        $idsToDelete = $data['ids'];
        $properties = loadProperties();

        // 指定されたIDの物件を削除
        $properties = array_filter($properties, function($prop) use ($idsToDelete) {
            return !in_array($prop['id'], $idsToDelete);
        });
        $properties = array_values($properties); // インデックスを振り直す

        saveProperties($properties);
        echo json_encode(['success' => true, 'deleted' => $idsToDelete], JSON_UNESCAPED_UNICODE);
        break;

    default:
        http_response_code(405);
        echo json_encode(['error' => 'Method not allowed'], JSON_UNESCAPED_UNICODE);
}
