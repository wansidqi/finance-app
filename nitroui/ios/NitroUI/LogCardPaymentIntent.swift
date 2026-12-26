import AppIntents
import Foundation

/// The "Log Card Payment" action the user adds to a Shortcuts automation
/// (trigger: Transaction, i.e. an Apple Pay tap in Wallet). It only queues
/// the payment; the app turns it into a transaction to review the next time
/// it opens. Runs in the background without opening the app.
///
/// Amount is taken as text because the Transaction trigger hands over a
/// currency value ("RM12.50"); the app parses it (local/capture-parser.ts).
///
/// The queue key and item shape must stay in step with
/// Modules/TransactionCapture/ios/TransactionCaptureQueue.swift.
@available(iOS 16.0, *)
struct LogCardPaymentIntent: AppIntent {
  nonisolated(unsafe) static var title: LocalizedStringResource = "Log Card Payment"
  nonisolated(unsafe) static var description = IntentDescription(
    "Records an Apple Pay payment in Zakat Tracker as a transaction. Use it in a Transaction automation."
  )
  nonisolated(unsafe) static var openAppWhenRun: Bool = false

  @Parameter(title: "Amount")
  var amount: String

  @Parameter(title: "Merchant")
  var merchant: String?

  @Parameter(title: "Card")
  var card: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Log \(\.$amount) at \(\.$merchant)") {
      \.$card
    }
  }

  func perform() async throws -> some IntentResult {
    let key = "transactionCapture.queue"
    var items: [[String: Any]] = []
    if let data = UserDefaults.standard.data(forKey: key),
       let existing = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
      items = existing
    }
    items.append([
      "id": UUID().uuidString,
      "source": "ios_shortcut",
      "app": "apple_pay",
      "appLabel": card ?? "Apple Pay",
      "title": merchant ?? "",
      "text": "",
      "amount": amount,
      "merchant": merchant ?? "",
      "postedAt": Int(Date().timeIntervalSince1970 * 1000),
    ])
    if items.count > 300 { items = Array(items.suffix(300)) }
    if let data = try? JSONSerialization.data(withJSONObject: items) {
      UserDefaults.standard.set(data, forKey: key)
    }
    return .result()
  }
}
