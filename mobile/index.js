// SafeHerAI's entry point.
// The Safe Journey background task must be defined before anything else runs: Android may start the app
// in the background only to deliver a position, with no screen open.
import './src/journey/tracking';
import 'expo-router/entry';
