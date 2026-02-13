<?php
/**
 * Stripe Billing Meter Event送信
 * 決済確定時にプラットフォーム手数料を記録
 */

require_once __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$stripeSecretKey = defined('STRIPE_SECRET_KEY') ? STRIPE_SECRET_KEY : '';

if (empty($stripeSecretKey)) {
    echo json_encode(['error' => 'Stripe not configured'], JSON_UNESCAPED_UNICODE);
    exit;
}

// POSTデータ取得
$input = json_decode(file_get_contents('php://input'), true);
$eventName = isset($input['event_name']) ? $input['event_name'] : 'cleaning_task_completed';
$stripeCustomerId = isset($input['stripe_customer_id']) ? $input['stripe_customer_id'] : '';
$platformFee = isset($input['platform_fee']) ? (int)$input['platform_fee'] : 0;
$taskId = isset($input['task_id']) ? $input['task_id'] : '';

if (empty($stripeCustomerId)) {
    echo json_encode(['error' => 'Stripe Customer IDが必要です'], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($platformFee <= 0) {
    echo json_encode(['error' => '手数料が不正です'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Billing Meter Event送信
$data = [
    'event_name' => $eventName,
    'timestamp' => time(),
    'payload' => [
        'stripe_customer_id' => $stripeCustomerId,
        'value' => $platformFee, // プラットフォーム手数料（円）
        'task_id' => $taskId,
    ],
];

$ch = curl_init('https://api.stripe.com/v1/billing/meter_events');
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => http_build_query([
        'event_name' => $data['event_name'],
        'timestamp' => $data['timestamp'],
        'payload[stripe_customer_id]' => $data['payload']['stripe_customer_id'],
        'payload[value]' => $data['payload']['value'],
        'payload[task_id]' => $data['payload']['task_id'],
    ]),
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . $stripeSecretKey,
        'Content-Type: application/x-www-form-urlencoded',
    ],
    CURLOPT_TIMEOUT => 30,
]);

$response = curl_exec($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

if ($httpCode !== 200) {
    $errorData = json_decode($response, true);
    echo json_encode([
        'success' => false,
        'error' => 'Meter event failed',
        'details' => $errorData,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$meterEvent = json_decode($response, true);

echo json_encode([
    'success' => true,
    'event_name' => $eventName,
    'platform_fee' => $platformFee,
    'stripe_customer_id' => $stripeCustomerId,
    'timestamp' => $data['timestamp'],
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
