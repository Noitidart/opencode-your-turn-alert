import fs from 'fs';

const sessionTitles = new Map();
const childSessionIds = new Set();

let lastAlertTime = 0;

// Sometimes the permission.asked event happens multiple times as multiple
// permissions are needed. This is to prevent the alert from being shown
// multiple times. I chose alert because in case event X happens and dialog
// shows for it, then event Y happens I want event Y dialog thrown away because
// when user comes to Cursor he will see what the first event dialog is hung up
// at which would be for event X.
const ALERT_THROTTLE_TIME = 1500;

export const YourTurnAlert = async (inputs) => {
  // prependToLog('inputs:\n' + JSON.stringify(inputs, null, 2));

  return {
    event: async ({ event }) => {
      // prependToLog(
      //   event.type + '\n' + JSON.stringify(event.properties, null, 2)
      // );

      if (
        event.type === 'session.updated' &&
        event.properties?.info?.id &&
        event.properties.info.title
      ) {
        sessionTitles.set(
          event.properties.info.id,
          event.properties.info.title
        );
      }

      // A child session was created if it has a parent ID on create.
      if (
        event.type === 'session.created' &&
        event.properties?.info?.parentID
      ) {
        childSessionIds.add(event.properties.sessionID);
      }

      if (
        event.type === 'session.idle' ||
        event.type === 'permission.asked' ||
        event.type === 'question.asked'
      ) {
        const isChildSession = childSessionIds.has(event.properties?.sessionID);
        if (isChildSession && event.type === 'session.idle') {
          // Don't alert on child session completion because the parent
          // session may not be done, so if user comes over to look, they will
          // see parent is still working and it's not yet the user's turn.
          return;
        }

        const now = Date.now();
        if (now - lastAlertTime < ALERT_THROTTLE_TIME) {
          return;
        }
        lastAlertTime = now;

        const promises = [];

        await inputs.$`osascript -e 'tell application "System Events" to get name of first process whose frontmost is true' > /tmp/frontmost.txt`;
        const frontmostAppValue = fs
          .readFileSync('/tmp/frontmost.txt', 'utf8')
          .trim();

        if (frontmostAppValue !== 'Cursor') {
          const sessionTitle = event.properties?.sessionID
            ? sessionTitles.get(event.properties.sessionID) || 'OpenCode'
            : 'OpenCode';

          let body;
          if (event.type === 'session.idle') {
            body = 'Response is ready.';
          } else if (event.type === 'permission.asked') {
            body = 'Permission is needed.';
          } else if (event.type === 'question.asked') {
            body = 'Questions came up.';
          } else {
            body = 'Unhandled event type';
          }

          const dialogPromise = inputs.$`osascript -e 'display dialog "${body}" with title "${sessionTitle}" buttons {"Dismiss", "Go to Cursor"} default button "Go to Cursor"' -e 'if button returned of result is "Go to Cursor" then tell application "Cursor" to activate' >/dev/null`;
          promises.push(dialogPromise);
        }

        const beepPromise = inputs.$`afplay /System/Library/Sounds/Blow.aiff`;
        promises.push(beepPromise);

        await Promise.all(promises);
      }
    }
  };
};

function prependToLog(content) {
  const filePath = process.env.HOME + '/Desktop/debug.md';
  const existing = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, 'utf8')
    : '';
  fs.writeFileSync(filePath, content + '\n\n-------\n\n' + existing);
}
