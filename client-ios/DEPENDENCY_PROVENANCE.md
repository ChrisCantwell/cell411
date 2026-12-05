# Historical dependency provenance

`Podfile` and `Podfile.lock` were retained as historical upstream/version/checksum records. Bundled `Pods`, `PSLocation.framework` and `WowzaGoCoderSDK.framework` were excluded, including their executable scripts, code signatures, generated support files and dependency symlinks. No dependency installer or inherited script was run. No upstream download or checksum attestation was performed.

Preserved license and acknowledgment files from Pods are in `THIRD_PARTY_NOTICES/Pods`; they may be empty where the inherited snapshot contained placeholders. Do not treat presence of a license filename as proof of applicable terms. Original embedded helper source and attribution remain in `cell411/Utilities/Third_Party_Libraries`; resolve any missing license grants before redistribution. PSLocation and Wowza provenance/redistribution is unverified; obtain replacement implementations or independently licensed SDKs. The root custom license must remain unchanged.
