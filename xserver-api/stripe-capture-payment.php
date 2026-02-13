<?php
/**
 * Stripe Payment Capture (売上確定)
 * AI検品完了時に仮売上を確定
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
$paymentIntentId = isset($input['payment_intent_id']) ? $input['payment_intent_id'] : '';

if (empty($paymentIntentId)) {
    echo json_encode(['error' => 'Payment Intent IDが必要です'], JSON_UNESCAPED_UNICODE);
    exit;
}

// Payment Intentをキャプチャ
$ch = curl_init("https://api.stripe.com/v1/payment_intents/{$paymentIntentId}/capture");
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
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
        'error' => 'Capture failed',
        'details' => $errorData,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

$paymentIntent = json_decode($response, true);

// メタデータから手数料情報を取得
$metadata = $paymentIntent['metadata'] ?? [];
$platformFee = isset($metadata['platform_fee']) ? (int)$metadata['platform_fee'] : 0;
$crewAmount = isset($metadata['crew_amount']) ? (int)$metadata['crew_amount'] : 0;

echo json_encode([
    'success' => true,
    'payment_intent_id' => $paymentIntent['id'],
    'status' => $paymentIntent['status'],
    'amount_captured' => $paymentIntent['amount_received'],
    'platform_fee' => $platformFee,
    'crew_amount' => $crewAmount,
], JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
