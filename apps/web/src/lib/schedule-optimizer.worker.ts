import {
    suggestSchedules,
    type Preferences,
    type Result,
    type Subject
} from '#/lib/schedule-optimizer';

export interface OptimizerJob {
    subjects: Subject[];
    preferences: Preferences;
}

/** `ready` avisa que o programa já baixou: daí em diante o tempo é só de conta. */
export type OptimizerReply = { ready: true } | { result: Result } | { failed: true };

const reply = (message: OptimizerReply) => self.postMessage(message, { transfer: [] });

self.addEventListener('message', (event: MessageEvent<OptimizerJob>) => {
    try {
        const { subjects, preferences } = event.data;
        if (
            subjects.length > 100 ||
            subjects.reduce((count, subject) => count + subject.options.length, 0) > 5000
        )
            throw new Error('Opções demais');
        reply({ result: suggestSchedules(subjects, preferences) });
    } catch {
        reply({ failed: true });
    }
});
reply({ ready: true });
