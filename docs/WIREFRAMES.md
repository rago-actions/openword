# OpenWord Wireframes

Low-fidelity layouts of every screen. Red callouts explain behaviour.
For the real look, see the screenshots in the [README](../README.md#screenshots).

## Navigation flow

```mermaid
flowchart LR
    Launch([App opens]) --> Session{Signed in?}
    Session -- No --> SignIn[1 · Sign in]
    SignIn -- Google / Apple + 18+ tick --> Today
    Session -- Yes --> Today

    subgraph Tabs
        Today[2 · Today] <--> Carecell[3 · Carecell] <--> Plan[5 · Plan]
    end

    Carecell -- "+ Join / New Group" --> JoinCreate[4 · Join or create]
    Carecell -. no group yet .-> JoinCreate
    JoinCreate -- join or create --> Carecell
    Plan -- Settings --> Settings[6 · Settings]
    Settings -- Sign out / Delete account --> SignIn
```

## Screens

| | |
| --- | --- |
| ![Sign in](wireframes/1-sign-in.svg) | ![Today](wireframes/2-today.svg) |
| ![Carecell](wireframes/3-carecell.svg) | ![Join or create](wireframes/4-join-create.svg) |
| ![Plan](wireframes/5-plan.svg) | ![Settings](wireframes/6-settings.svg) |
