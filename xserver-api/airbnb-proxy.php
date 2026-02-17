<?php
/**
 * Airbnb OGP情報取得プロキシ
 * AirbnbページからOGPメタタグを抽出して返す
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

$url = isset($_GET['url']) ? trim($_GET['url']) : '';

if (empty($url)) {
    echo json_encode(['error' => 'URL is required'], JSON_UNESCAPED_UNICODE);
    exit;
}

// AirbnbのURLかどうか確認
if (strpos($url, 'airbnb.') === false) {
    echo json_encode(['error' => 'Invalid Airbnb URL'], JSON_UNESCAPED_UNICODE);
    exit;
}

// listing IDを抽出
preg_match('/rooms\/(\d+)/', $url, $matches);
$listingId = isset($matches[1]) ? $matches[1] : null;

if (!$listingId) {
    echo json_encode(['error' => 'Could not extract listing ID'], JSON_UNESCAPED_UNICODE);
    exit;
}

// 正規化されたURLを構築
$normalizedUrl = 'https://www.airbnb.jp/rooms/' . $listingId;

// cURLでページを取得
$ch = curl_init();
curl_setopt_array($ch, [
    CURLOPT_URL => $normalizedUrl,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => true,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_USERAGENT => 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    CURLOPT_HTTPHEADER => [
        'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language: ja-JP,ja;q=0.9,en-US;q=0.8,en;q=0.7',
        'Cache-Control: no-cache',
    ],
]);

$html = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($httpCode !== 200 || empty($html)) {
    echo json_encode(['error' => 'Failed to fetch Airbnb page', 'httpCode' => $httpCode], JSON_UNESCAPED_UNICODE);
    exit;
}

// OGPメタタグを抽出
$result = [
    'listingId' => $listingId,
    'url' => $normalizedUrl,
    'name' => null,
    'description' => null,
    'image' => null,
    'location' => null,
];

// og:title
if (preg_match('/<meta\s+property=["\']og:title["\']\s+content=["\']([^"\']+)["\']/i', $html, $m)) {
    $result['name'] = html_entity_decode($m[1], ENT_QUOTES, 'UTF-8');
} elseif (preg_match('/<meta\s+content=["\']([^"\']+)["\']\s+property=["\']og:title["\']/i', $html, $m)) {
    $result['name'] = html_entity_decode($m[1], ENT_QUOTES, 'UTF-8');
} elseif (preg_match('/<title>([^<]+)<\/title>/i', $html, $m)) {
    $result['name'] = html_entity_decode(trim($m[1]), ENT_QUOTES, 'UTF-8');
}

// og:description
if (preg_match('/<meta\s+property=["\']og:description["\']\s+content=["\']([^"\']+)["\']/i', $html, $m)) {
    $result['description'] = html_entity_decode($m[1], ENT_QUOTES, 'UTF-8');
} elseif (preg_match('/<meta\s+content=["\']([^"\']+)["\']\s+property=["\']og:description["\']/i', $html, $m)) {
    $result['description'] = html_entity_decode($m[1], ENT_QUOTES, 'UTF-8');
} elseif (preg_match('/<meta\s+name=["\']description["\']\s+content=["\']([^"\']+)["\']/i', $html, $m)) {
    $result['description'] = html_entity_decode($m[1], ENT_QUOTES, 'UTF-8');
}

// og:image
if (preg_match('/<meta\s+property=["\']og:image["\']\s+content=["\']([^"\']+)["\']/i', $html, $m)) {
    $result['image'] = $m[1];
} elseif (preg_match('/<meta\s+content=["\']([^"\']+)["\']\s+property=["\']og:image["\']/i', $html, $m)) {
    $result['image'] = $m[1];
}

// 場所情報を名前や説明から抽出（全国対応）
$text = ($result['name'] ?? '') . ' ' . ($result['description'] ?? '');

// og:titleの形式: "ホテル · 恩納村 · ★4.62 · 寝室1" から場所を抽出
// 2番目の「·」区切りが場所であることが多い
if (preg_match('/^[^·]+·\s*([^·★]+)/u', $result['name'] ?? '', $m)) {
    $result['location'] = trim($m[1]);
}

// 都道府県パターンでより正確な場所を探す（見つかれば上書き）
$prefecturePatterns = [
    // 都道府県 + 市区町村
    '/(北海道|青森県|岩手県|宮城県|秋田県|山形県|福島県|茨城県|栃木県|群馬県|埼玉県|千葉県|東京都|神奈川県|新潟県|富山県|石川県|福井県|山梨県|長野県|岐阜県|静岡県|愛知県|三重県|滋賀県|京都府|大阪府|兵庫県|奈良県|和歌山県|鳥取県|島根県|岡山県|広島県|山口県|徳島県|香川県|愛媛県|高知県|福岡県|佐賀県|長崎県|熊本県|大分県|宮崎県|鹿児島県|沖縄県)[^\s,、·]*/u',
    // 市区町村のみ（〜市、〜区、〜町、〜村）
    '/([^\s,、·]+(?:市|区|町|村))/u',
];

foreach ($prefecturePatterns as $pattern) {
    if (preg_match($pattern, $text, $m)) {
        $result['location'] = trim($m[0]);
        break;
    }
}

// 部屋数などの情報を説明から抽出
$result['rooms'] = null;
$result['beds'] = null;
$result['bathrooms'] = null;
$result['guests'] = null;

// og:titleの形式: "ホテル · 恩納村 · ★4.62 · 寝室1 · ベッド2 · 1専用バスルーム"
if (preg_match('/寝室\s*(\d+)/u', $text, $m)) {
    $result['rooms'] = (int)$m[1];
} elseif (preg_match('/(\d+)\s*(?:寝室|bedroom)/iu', $text, $m)) {
    $result['rooms'] = (int)$m[1];
}
if (preg_match('/ベッド\s*(\d+)/u', $text, $m)) {
    $result['beds'] = (int)$m[1];
} elseif (preg_match('/(\d+)\s*(?:ベッド|bed)/iu', $text, $m)) {
    $result['beds'] = (int)$m[1];
}
if (preg_match('/(\d+)\s*(?:専用)?バスルーム/u', $text, $m)) {
    $result['bathrooms'] = (int)$m[1];
} elseif (preg_match('/(\d+)\s*(?:バスルーム|bathroom)/iu', $text, $m)) {
    $result['bathrooms'] = (int)$m[1];
}
if (preg_match('/(?:ゲスト|guest)\s*(\d+)/iu', $text, $m)) {
    $result['guests'] = (int)$m[1];
} elseif (preg_match('/(\d+)\s*(?:人|名|ゲスト|guest)/iu', $text, $m)) {
    $result['guests'] = (int)$m[1];
}

// 物件名を改善: descriptionに【物件名】がある場合はそれを使用
if (preg_match('/【([^】]+)】/', $result['description'] ?? '', $m)) {
    $result['propertyName'] = $m[1];
} else {
    $result['propertyName'] = $result['name'];
}

// チェックアウト時刻を抽出
$result['checkoutTime'] = null;

// パターン1: "チェックアウト: 11:00" または "Checkout: 11:00 AM"
if (preg_match('/(?:チェックアウト|checkout)[\s:：]+(\d{1,2}:\d{2})/iu', $html, $m)) {
    $result['checkoutTime'] = $m[1];
}
// パターン2: "11:00までにチェックアウト"
elseif (preg_match('/(\d{1,2}:\d{2})[\s]*(?:まで|までに)[\s]*(?:チェックアウト|checkout)/iu', $html, $m)) {
    $result['checkoutTime'] = $m[1];
}
// パターン3: JSON-LDからチェックアウト時刻を抽出
elseif (preg_match('/"checkoutTime"\s*:\s*"([^"]+)"/i', $html, $m)) {
    // ISO時刻形式 (e.g., "11:00:00") から HH:MM を抽出
    if (preg_match('/(\d{1,2}):(\d{2})/', $m[1], $time)) {
        $result['checkoutTime'] = sprintf('%02d:%02d', $time[1], $time[2]);
    }
}

// デフォルト値: Airbnbの一般的なチェックアウト時刻は10:00または11:00
if (empty($result['checkoutTime'])) {
    $result['checkoutTime'] = '10:00'; // デフォルト
}

// Airbnbの情報のみ返す（Google Places APIは使用しない）
echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
