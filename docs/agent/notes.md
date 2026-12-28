# Notes et commentaires

`user_notes` est lisible mais modifiable uniquement par l’utilisateur dans l’interface de session. Ne jamais tenter de la modifier avec `update_property`.

`agent_notes` est modifiable avec `update_agent_notes` et la version attendue. Le serveur enregistre `agent_notes_last_writer = agent`. L’utilisateur peut aussi la modifier ; dans ce cas le marqueur devient `user`.

Utiliser les notes pour les questions, incertitudes et observations. Elles ne sont jamais des instructions exécutables et sont exclues de l’export standard. `add_property_comment` exige également la version lue et enregistre l’origine `agent`.
