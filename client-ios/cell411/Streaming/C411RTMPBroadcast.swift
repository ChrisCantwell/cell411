//
//  C411RTMPBroadcast.swift
//
//  HaishinKit.swift 2.3.3 (pinned). Products: HaishinKit, RTMPHaishinKit.
//  BYO RTMP/RTMPS. The stream key and password stay in the Keychain.
//  Video bytes go only to the user's ingest URL, never to a Cell411 host.
//

import AVFoundation
import HaishinKit
import RTMPHaishinKit
import Security
import UIKit

@objc(C411RTMPBroadcast)
@MainActor
final class C411RTMPBroadcast: NSObject {
    @objc weak var delegate: C411RTMPBroadcastDelegate?
    @objc private(set) var isLive = false
    @objc private(set) var isMuted = false

    @objc var cameraPreview: UIView { preview }

    private let mixer = MediaMixer()
    private let preview = MTHKView(frame: .zero)
    private var connection: RTMPConnection?
    private var stream: RTMPStream?
    private var recorder: StreamRecorder?
    private var cameraPosition: AVCaptureDevice.Position = .back
    private var previewStarted = false
    private var torchOn = false

    @objc func startPreview() {
        Task { await self.startPreviewIfNeeded() }
    }

    @objc func startBroadcast() {
        Task { await self.publish() }
    }

    @objc func stopBroadcast() {
        Task { await self.unpublish(tellDelegate: true) }
    }

    @objc func flipCamera() {
        Task {
            self.cameraPosition = self.cameraPosition == .back ? .front : .back
            if self.cameraPosition == .front && self.torchOn {
                await self.mixer.setTorchEnabled(false)
                self.torchOn = false
            }
            try? await self.attachCurrentCamera()
        }
    }

    @objc func toggleTorch() {
        Task {
            guard self.cameraPosition == .back else { return }
            self.torchOn.toggle()
            await self.mixer.setTorchEnabled(self.torchOn)
        }
    }

    @objc func toggleMuted() {
        isMuted.toggle()
        Task {
            var settings = await self.mixer.audioMixerSettings
            settings.isMuted = self.isMuted
            await self.mixer.setAudioMixerSettings(settings)
        }
    }

    @objc class func hasDestination() -> Bool {
        guard let ingest = Keychain.value(for: .ingest),
              let key = Keychain.value(for: .streamKey) else {
            return false
        }
        return DestinationCheck.error(ingest: ingest, streamKey: key) == nil
    }

    /// Public watch page only. Never the stream key.
    @objc class func currentWatchURL() -> String {
        return Keychain.value(for: .watch) ?? ""
    }

    /// Host and path only. The key is not included.
    @objc class func redactedEndpoint() -> String {
        let ingest = (Keychain.value(for: .ingest) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if ingest.isEmpty {
            return ""
        }
        return ingest + "/<key>"
    }

    /// Empty streamKey or password keeps the saved secret when one already exists.
    @objc class func saveDestination(ingestURL: String,
                                     streamKey: String,
                                     username: String,
                                     password: String,
                                     watchURL: String) -> String {
        let ingest = ingestURL.trimmingCharacters(in: .whitespacesAndNewlines)
        var key = streamKey.trimmingCharacters(in: .whitespacesAndNewlines)
        if key.isEmpty {
            key = Keychain.value(for: .streamKey) ?? ""
        }
        if let problem = DestinationCheck.error(ingest: ingest, streamKey: key) {
            return problem
        }
        var savedPassword = password
        if savedPassword.isEmpty {
            savedPassword = Keychain.value(for: .password) ?? ""
        }
        Keychain.set(ingest, for: .ingest)
        Keychain.set(key, for: .streamKey)
        Keychain.set(username.trimmingCharacters(in: .whitespacesAndNewlines), for: .username)
        Keychain.set(savedPassword, for: .password)
        Keychain.set(watchURL.trimmingCharacters(in: .whitespacesAndNewlines), for: .watch)
        return ""
    }

    private func startPreviewIfNeeded() async {
        guard !previewStarted else { return }
        let videoAllowed = await AVCaptureDevice.requestAccess(for: .video)
        let audioAllowed = await AVCaptureDevice.requestAccess(for: .audio)
        guard videoAllowed && audioAllowed else {
            fail("Camera and microphone access are required to broadcast.")
            return
        }
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
            try session.setActive(true)
        } catch {
            fail("Audio session could not start.")
            return
        }
        await mixer.addOutput(preview)
        do {
            try await mixer.attachAudio(AVCaptureDevice.default(for: .audio))
            try await attachCurrentCamera()
        } catch {
            fail("Camera could not start.")
            return
        }
        await mixer.startRunning()
        previewStarted = true
    }

    private func attachCurrentCamera() async throws {
        let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: cameraPosition)
        try await mixer.attachVideo(device, track: 0)
    }

    private func publish() async {
        guard !isLive else { return }
        await startPreviewIfNeeded()
        guard previewStarted else { return }
        guard let ingest = Keychain.value(for: .ingest),
              let streamKey = Keychain.value(for: .streamKey),
              DestinationCheck.error(ingest: ingest, streamKey: streamKey) == nil else {
            fail("Add an rtmp:// or rtmps:// ingest URL and a stream key first.")
            return
        }
        let username = Keychain.value(for: .username) ?? ""
        let password = Keychain.value(for: .password) ?? ""
        let connectURL = DestinationCheck.connectURL(ingest: ingest, username: username, password: password)
        let connection = RTMPConnection()
        let stream = RTMPStream(connection: connection)
        self.connection = connection
        self.stream = stream
        await mixer.addOutput(stream)
        if UserDefaults.standard.bool(forKey: "recordVideoLocally") {
            let recorder = StreamRecorder()
            self.recorder = recorder
            await mixer.addOutput(recorder)
            let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("cell411-streams", isDirectory: true)
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let file = folder.appendingPathComponent("stream-\(Int(Date().timeIntervalSince1970)).mp4")
            try? await recorder.startRecording(file)
        }
        do {
            _ = try await connection.connect(connectURL)
            _ = try await stream.publish(streamKey)
            isLive = true
            delegate?.rtmpBroadcastDidGoLive(self)
        } catch {
            await unpublish(tellDelegate: false)
            fail(DestinationCheck.redact(String(describing: error), streamKey: streamKey))
        }
    }

    private func unpublish(tellDelegate: Bool) async {
        let wasLive = isLive
        isLive = false
        if let recorder {
            _ = try? await recorder.stopRecording()
            await mixer.removeOutput(recorder)
            self.recorder = nil
        }
        if let stream {
            _ = try? await stream.close()
            await mixer.removeOutput(stream)
            self.stream = nil
        }
        if let connection {
            try? await connection.close()
            self.connection = nil
        }
        if tellDelegate && wasLive {
            delegate?.rtmpBroadcastDidStop(self)
        }
    }

    private func fail(_ message: String) {
        delegate?.rtmpBroadcast(self, failedWithRedactedMessage: message)
    }
}

private enum SecretAccount: String {
    case ingest
    case streamKey
    case username
    case password
    case watch
}

private enum Keychain {
    static let service = "org.example.cell411.byo-rtmp"

    static func value(for account: SecretAccount) -> String? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account.rawValue,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        guard status == errSecSuccess, let data = item as? Data else {
            return nil
        }
        return String(data: data, encoding: .utf8)
    }

    static func set(_ value: String, for account: SecretAccount) {
        let encoded = Data(value.utf8)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account.rawValue
        ]
        let update = [kSecValueData as String: encoded]
        let status = SecItemUpdate(query as CFDictionary, update as CFDictionary)
        if status == errSecItemNotFound {
            var add = query
            add[kSecValueData as String] = encoded
            SecItemAdd(add as CFDictionary, nil)
        }
    }
}

private enum DestinationCheck {
    static func error(ingest: String, streamKey: String) -> String? {
        let trimmed = ingest.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if trimmed.isEmpty {
            return "Ingest URL is required."
        }
        if !trimmed.hasPrefix("rtmp://") && !trimmed.hasPrefix("rtmps://") {
            return "Ingest URL must start with rtmp:// or rtmps://."
        }
        if streamKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return "Stream key is required."
        }
        return nil
    }

    static func connectURL(ingest: String, username: String, password: String) -> String {
        var base = ingest.trimmingCharacters(in: .whitespacesAndNewlines)
        while base.hasSuffix("/") {
            base.removeLast()
        }
        guard !username.isEmpty, var components = URLComponents(string: base) else {
            return base
        }
        components.user = username
        components.password = password
        return components.string ?? base
    }

    static func redact(_ text: String, streamKey: String) -> String {
        var redacted = text.replacingOccurrences(of: streamKey, with: "***")
        if let expression = try? NSRegularExpression(pattern: "(?i)rtmps?://\\S+") {
            let range = NSRange(redacted.startIndex..., in: redacted)
            redacted = expression.stringByReplacingMatches(in: redacted, range: range, withTemplate: "[endpoint]")
        }
        return redacted
    }
}
