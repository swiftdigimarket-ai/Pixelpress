# Pixelpress
Smaller files. Bigger canvas

## Screen sharing
Use Share Screen in the header to present a desktop screen or join with an invite link. Mobile browsers can view a session. The browser must support screen capture and the site must use HTTPS (or localhost).

This prototype uses PeerJS Cloud for signaling and its public CDN for the PeerJS client. Streams are sent using WebRTC. Availability depends on the third-party service and network connectivity. Some networks require a TURN relay, which is not configured here. Meeting links should be shared only with intended viewers. No recording or audio is included.
